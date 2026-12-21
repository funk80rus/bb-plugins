/**
<module id="ui.personal_data" domain="dom.platform" layer="layer.ui" tech="tech.react tech.bb_plugin_sdk">
  <purpose>Share navigation and live trip data between the Personal blocks without import cycles.</purpose>
  <context>Data refreshes on the personal-changed realtime signal, which the server publishes after every write, including writes agents make through the CLI.</context>
  <map>
    <entry name="useOpen" kind="func">Navigate inside the Personal section by sub-path.</entry>
    <entry name="useTrips" kind="func">Trip summaries kept fresh by the realtime signal.</entry>
  </map>
</module>
*/
import { useCallback, useEffect, useState } from "react";
import { useBbNavigate, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { TripSummary, rpcContract } from "../server";

export function useOpen() {
  const navigate = useBbNavigate();
  return useCallback((subPath: string) => navigate.toPluginPanel("personal", { subPath }), [navigate]);
}

export function useTrips(): { trips: TripSummary[] | null; error: string | null } {
  const rpc = useRpc<typeof rpcContract>();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    rpc.call("trips_list", null).then(
      (result) => { setTrips(result.trips as TripSummary[]); setError(null); },
      (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
    );
  }, [rpc]);
  useEffect(load, [load]);
  useRealtime("personal-changed", load);
  return { trips, error };
}
