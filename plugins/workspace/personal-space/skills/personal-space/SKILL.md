---
name: personal-space
description: Record trip plans, places, day plans, budget, expenses and notes into the trip card of the current trip chat with `bb personal trip`. Use inside a Personal trip chat when the user tells what is planned, what happened or what was spent.
---

# Personal — trip commands

`bb personal trip …` changes **only the trip bound to the chat you run it from**. There is no trip id; in any other thread the command is refused ("This chat is not a trip chat").

Start with `bb personal trip show` to see the card (ids of places and expenses are in brackets).

| What | Command |
|---|---|
| Card | `bb personal trip show` |
| Title / dates | `bb personal trip title <text>` · `bb personal trip dates <start> <end>` |
| Where the trip starts and ends | `bb personal trip origin <name> [--url <maps link>]` |
| Hotel or apartment | `bb personal trip place add <name> --from <check-in> --to <check-out> [--url <maps link>] [--note <text>]` |
| Day visit (ski resort, baths, museum) | `bb personal trip place add <name> --from <date> --to <date> --visit [--url <maps link>]` |
| Remove a place | `bb personal trip place remove <place-id>` |
| Day plans | `bb personal trip day add <date> <text>` · `day remove <date> <number>` · `day clear <date>` |
| Budget | `bb personal trip budget <amount> [currency]` |
| Expense | `bb personal trip expense add <amount> <note> [--date <date>] [--category transport\|stay\|ski\|food\|fun\|other]` |
| Remove an expense | `bb personal trip expense remove <expense-id>` |
| Free notes | `bb personal trip section set <name> <markdown>` · `section append <name> <markdown>` · `section remove <name>` |

- Dates: `YYYY-MM-DD` or `DD.MM` (the trip's year). Places and plans must fall inside the trip dates.
- Amounts: `120`, `120,50`, `120 PLN`, `120zł`. Expenses must be in the trip currency (PLN unless the budget set another one); one expense per purchase.
- A stay covers the nights from `--from` to the day before `--to` (the check-out day).
- Everything that is not dates, places, plans or money goes into a named section.
- After recording, tell the user briefly what was saved.
