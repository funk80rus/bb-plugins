/**
<module id="calendar.gateway" domain="dom.calendar" layer="layer.service" tech="tech.mcp_gateway">
  <purpose>Read Google Calendar through bb's MCP gateway without ever switching gcal on globally and without any path to a write tool.</purpose>
  <context>The gateway exposes no tool-call RPC to plugins, and an owner CLI call cannot see a globally-off connection, so calls run as the plugin's hidden service thread where gcal is switched on for that thread only (decision.cal.service_thread). Only READ_TOOLS can reach the port; any other name is refused before the call. list_events takes local timestamps without offset or Z and pages with nextPageToken; at most MAX_PAGES pages are read per calendar and window.</context>
  <requirements refs="spec.cal.read_only spec.cal.gateway_scope decision.cal.service_thread"/>
  <map>
    <entry name="GatewayPort" kind="class">Port: read a connection's global default, switch it on for one thread, call a tool as a thread.</entry>
    <entry name="READ_TOOLS" kind="const">The only gcal tools the plugin may call.</entry>
    <entry name="CalendarInfo" kind="class">One calendar as listed by gcal.</entry>
    <entry name="RawEvent" kind="class">One event as returned by gcal list_events.</entry>
    <entry name="CalendarGateway" kind="class">Prepare service-thread access, list calendars, list events of a window.</entry>
  </map>
  <invariants>
    <invariant id="inv.calendar.gateway.read_only" checks="spec.cal.read_only" accepts="all_ok" proof="exp.cal.read_only" logs="cal.gateway.tool"/>
    <invariant id="inv.calendar.gateway.scope" checks="spec.cal.gateway_scope" accepts="eq" proof="exp.cal.gateway_scope" logs="cal.gateway.access"/>
  </invariants>
  <changes last="0.1.0 initial gateway adapter"/>
</module>
*/
import { moduleLogger } from "./grace-log.ts";

const log = moduleLogger("calendar.gateway", "dom.calendar", "layer.service", "lib/calendar-gateway.ts");

export interface GatewayPort {
  /** Whether the connection is on by default for everything (its global switch). */
  connectionDefault(connection: string): Promise<boolean>;
  setThreadAccess(threadId: string, connection: string): Promise<void>;
  /** Call `<connection>__<tool>` as threadId and return the tool's structured content. */
  callTool(threadId: string, connection: string, tool: string, args: Record<string, unknown>): Promise<unknown>;
}

export const READ_TOOLS = ["list_calendars", "list_events"] as const;
type ReadTool = (typeof READ_TOOLS)[number];

export type CalendarInfo = { id: string; summary: string; timeZone?: string; primary?: boolean; description?: string };

export type RawEvent = {
  id: string;
  summary?: string;
  status?: string;
  htmlLink?: string;
  location?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
};

const MAX_PAGES = 5;

export class CalendarGateway {
  private readonly port: GatewayPort;
  private readonly serviceThread: () => Promise<string>;
  private readonly connection: string;
  private prepared: string | null = null;

  constructor(port: GatewayPort, serviceThread: () => Promise<string>, connection = "gcal") {
    this.port = port;
    this.serviceThread = serviceThread;
    this.connection = connection;
  }

  /** Switch gcal on for the service thread only; prove the global default did not move. */
  async ensureAccess(): Promise<string> {
    const threadId = await this.serviceThread();
    if (this.prepared === threadId) return threadId;
    const before = await this.port.connectionDefault(this.connection);
    await this.port.setThreadAccess(threadId, this.connection);
    const after = await this.port.connectionDefault(this.connection);
    log.check("cal.gateway.access", {
      claim: "spec.cal.gateway_scope",
      invariant: "inv.calendar.gateway.scope",
      expectation: "exp.cal.gateway_scope",
      value: after,
      expected: before,
      at: "CalendarGateway.ensureAccess",
      msg: "gcal was switched on for the service thread only; its global default is unchanged.",
      attrs: { connection: this.connection, global_default: after },
    });
    this.prepared = threadId;
    return threadId;
  }

  /** Call one gcal tool; names outside READ_TOOLS never reach the port. */
  async call(tool: string, args: Record<string, unknown>): Promise<unknown> {
    const allowed = (READ_TOOLS as readonly string[]).includes(tool);
    let reached = false;
    try {
      if (!allowed) throw new Error(`The Personal plugin only reads the calendar; "${tool}" is not allowed.`);
      const threadId = await this.ensureAccess();
      reached = true;
      return await this.port.callTool(threadId, this.connection, tool as ReadTool, args);
    } finally {
      // Evidence: whenever a call reached the gateway, the tool was a read tool.
      log.check("cal.gateway.tool", {
        claim: "spec.cal.read_only",
        invariant: "inv.calendar.gateway.read_only",
        expectation: "exp.cal.read_only",
        value: !reached || allowed,
        expected: true,
        at: "CalendarGateway.call",
        msg: allowed ? `Read tool ${tool} called.` : `Write or unknown tool ${tool} refused before the call.`,
        attrs: { tool, allowed, reached },
      });
    }
  }

  /** Calendars of the signed-in account. */
  async listCalendars(): Promise<CalendarInfo[]> {
    const result = (await this.call("list_calendars", {})) as { calendars?: CalendarInfo[] } | null;
    return result?.calendars ?? [];
  }

  /** Events of one calendar between two local timestamps (YYYY-MM-DDTHH:MM:SS). */
  async listEvents(calendarId: string, startLocal: string, endLocal: string): Promise<RawEvent[]> {
    const events: RawEvent[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const args: Record<string, unknown> = { calendarId, startTime: startLocal, endTime: endLocal, pageSize: 250, orderBy: "startTime" };
      if (pageToken) args.pageToken = pageToken;
      const result = (await this.call("list_events", args)) as { events?: RawEvent[]; nextPageToken?: string } | null;
      events.push(...(result?.events ?? []));
      pageToken = result?.nextPageToken;
      if (!pageToken) break;
    }
    return events;
  }
}
