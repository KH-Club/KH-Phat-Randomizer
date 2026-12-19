# Details

More about the Excel file, the rules and the code. Start with the [README](../README.md) if you have not used the app yet.

- [The downloaded file](#the-downloaded-file)
- [Common jobs](#common-jobs)
- [Rules and settings](#rules-and-settings)
- [Common problems](#common-problems)
- [For developers](#for-developers)

## The downloaded file

The downloaded file, `kh-camp-groups.xlsx`, holds the results and all settings. Upload it again at any time to continue.

| Sheet | Contents | Can I edit it and upload it again? |
| --- | --- | --- |
| `สรุปกลุ่ม` | Groups, one column each, for viewing and printing | Yes, move names between columns |
| `คืนที่ 1…n` | Circles for each night, for viewing and printing | No, the app does not read these. Edit `สรุปรายคน` instead |
| `ตารางเวียนโครง` | Rotation table | Yes, change Function names in the top table |
| `รายชื่อ` | Everyone, with their group | Yes |
| `สรุปรายคน` | Each person's circle number per night, ★ = leader | Yes |
| `คู่ต้องห้าม` | Forbidden pairs | Yes |
| `การตั้งค่า` | Saved settings | **No, never edit this by hand** |

You can change fonts and colours anywhere. In sheets that you will upload again, do not merge cells or insert rows above the header row. The one exception is `สรุปกลุ่ม`, which may have a title above the table.

## Common jobs

**Someone joins late.** Add a row for them in the `รายชื่อ` sheet of the downloaded file, leave `บ้าน` empty, and upload it. Everyone else is locked to their current group, so making the groups again only places the new person. If circles exist, the new person is put in the smallest circle each night, and you can move them.

**Use the same settings next year.** Upload last year's downloaded file first, then upload the new list. Settings that match the new columns are kept. The forbidden pairs come from the new file.

## Rules and settings

The app breaks a **hard rule** only when it cannot find a way to keep it. **Soft rules** are followed as closely as possible, and a higher importance counts for more. On the result pages, red marks a broken hard rule and yellow marks something that could be better.

Forbidden pairs are a hard rule, and the same list is used for groups and circles.

### Groups

| Setting | Type | Meaning |
| --- | --- | --- |
| Skill levels | – | Set automatically, one level per different answer in the column. Four answers give levels 0–3, where 0 means "cannot". Correct any answer that got the wrong level |
| Every group must have (ทุกกลุ่มต้องมี) | Hard | Each group needs at least one person at this level or above |
| Similar totals (ให้ผลรวมใกล้กัน) | Soft | The skill total of each group stays close to the average |
| Balance (คละคุณสมบัติ) | Soft | Each group has about the same mix as the whole camp |
| At most X (ค่าเดียวกันไม่เกิน) | Hard | No more than X people with the same value in one group |
| Lock (ล็อก) | Hard | The person stays in that group each time you make the groups |

### Rotation

| Setting | Type | Meaning |
| --- | --- | --- |
| Groups per day, closed days | Hard | Limits for each Function (โครง) |
| Not on consecutive days (โครงที่ห้ามไปติดกัน) | Hard | After the first Function, a group cannot go to the second one the next day. It can also apply in both directions. Choose the same Function twice to stop groups from staying there two days in a row |
| Locked cell 🔒 | Hard | Stays the same when you make the table again |
| No repeated Functions | Strong soft | Groups see every Function before repeating one. Repeats happen only when needed, such as when there are more days than Functions |
| Let all groups meet (ให้ทุกกลุ่มได้เจอกัน) | Soft | On by default. Every two groups are at the same Function on at least one day, when possible. The table at the bottom of the page shows how many days each pair meets |
| Not the same Function two days in a row | Soft | Gives way to meeting: a group may stay a second day if that lets more groups meet |

### Night circles

| Setting | Type | Meaning |
| --- | --- | --- |
| People per circle, at least (คนต่อวง) | – | Number of circles = people ÷ this number, rounded down. Some circles get one or more extra people |
| Never meet twice (ห้ามเจอคนเดิมซ้ำ) | Hard | Two people share a circle on one night at most |
| Staff in every circle (มีสตาฟทุกวง) | Hard | Set per night. Staff are also spread out evenly |
| Staff lead first (แนะนำคนนำวงเป็นสตาฟก่อน) | Preference | Set per night. The app picks a staff member as leader if the circle has one. Leading is shared so that the same people do not lead every night |
| Mix (คละคุณสมบัติ) | Soft | Avoids putting people with the same value in one circle. The role column only sees "staff" and "not staff" |
| At most X (ค่าเดียวกันไม่เกิน) | Hard | No more than X people with the same value in one circle |
| Already met at a Function (เคยเจอกันที่โครงแล้ว) | Soft | How much to avoid people who are at the same Function, from "not used" to "very important". The app counts the days in the whole rotation table, and more days count much more. Staff who stay at one Function are found by its name in their row. Does nothing without a rotation table |
| Lock (ล็อกคนไว้ในวง) | Hard | One person, one night, one circle |
| Thinking time (เวลาคิดสูงสุด) | – | 10 seconds by default. More time can give slightly better results. Also used when making groups |

## Common problems

| Problem | What to do |
| --- | --- |
| "มีชื่อซ้ำกัน" (duplicate names) | Make each name unique, for example by adding a surname or a number |
| Hard rules are still broken | The rules may be impossible to meet together. Read the warnings at the top of the settings page, then relax a rule: for example, use fewer nights, remove some locks, or ask for a lower skill level |
| Making groups again changes nothing | Everyone may be locked. Click **ปลดล็อกทั้งหมด** (unlock all) |
| My work disappeared | Work is saved only in the browser you used, and only for that address. `localhost:3000` and `localhost:3001` do not share data. Download the Excel file as your real backup |
| I want to start again | Click **เริ่มใหม่** at the top right. This deletes the work saved in the browser, so download it first |

**Privacy:** the Excel files contain real names and personal details. Do not commit them to Git or post them in public.

## For developers

Built with Next.js 16, React 19, TypeScript and Tailwind CSS 4. There is no server code and no database. Work is autosaved in the browser's `localStorage`.

```bash
npm run dev      # development server
npm test         # tests (Vitest)
npm run lint     # ESLint
npm run build    # production build, then run it with: npm start
```

This Next.js version differs from older ones. Read [AGENTS.md](../AGENTS.md) before changing Next.js code.

### Using it for another camp

Change the camp name, the circle title and the download file names in `src/lib/config.ts`. Column names, roles and rules are all set on screen, so they need no code changes.

### Code structure

In the code, a Function (โครง) is called a `project`, because `function` already means something else in TypeScript.

```
src/
  app/                    Next.js page, layout, and theme colours (globals.css)
  components/
    CampApp.tsx           All app state; starts the solvers in a Web Worker
    UploadStep.tsx        Step 1: people list (CampInfo.tsx = name and role columns)
    GroupStep.tsx         Step 2: groups (GroupSettingsView.tsx, GroupResult.tsx)
    RotationStep.tsx      Step 3: rotation table (RotationSettingsView.tsx)
    SettingsStep.tsx      Step 4: circle settings
    ResultStep.tsx        Step 5: view and edit circles
    CheckStep.tsx         Step 6: check a finished result
    ForbiddenPairs.tsx, SpreadRulesEditor.tsx, PersonPicker.tsx, ui.tsx
                          Shared parts
  lib/
    config.ts             Camp name, circle title, download file names
    types.ts              Main data types
    defaults.ts           Guesses the settings from the column names
    problem.ts            Turns people and settings into numbers for the solver
    solver.ts             Makes the circles
    groups.ts             Makes and checks the groups; imports existing ones
    rotation.ts           Makes and checks the rotation table
    projectDays.ts        Who is at which Function each day, used when making circles
    solver.worker.ts      Runs the solvers without freezing the page
    scoring.ts            Finds problems in circles (the messages on screen)
    check.ts              Step 6: new problems and swap suggestions
    leaders.ts            Picks circle leaders
    excel.ts              Reads and writes Excel files (what goes in each cell)
    excelStyle.ts         Colours and print layout of the downloaded file
    storage.ts            Autosave
    sample.ts             Sample camp of 50 made-up people
    *.test.ts             Tests
```

### How the solver works

All three solvers use simulated annealing. For circles (`src/lib/solver.ts`):

1. Start with random circles for every night.
2. Pick two people in different circles on the same night and try swapping them. Keep the swap if the score improves. Sometimes keep a worse one, but less and less often, so the search does not get stuck early.
3. Score = soft-rule penalties + 1000 for each broken hard rule. Lower is better.
4. Keep the best result found, and stop when time runs out or nothing improves.

A swap changes only two circles, so only those two are scored again. This keeps each try fast.

`groupCost` in `groups.ts` and `tableCost` in `rotation.ts` follow the same idea with simpler scoring, so they are a good place to start reading.

### Adding a new circle rule

1. Add a field to `Settings` in `types.ts`, and its default value in `defaults.ts`.
2. Turn it into numbers in `problem.ts`.
3. Add its penalty to `circleCost` in `solver.ts`.
4. Add the message for a broken rule in `scoring.ts`.
5. Add the control in `SettingsStep.tsx`.
6. Add a test in `solver.test.ts`.
