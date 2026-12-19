# KH Phat Randomizer

A web app that puts camp members into balanced groups and night talking circles, made for Kaihor Club (ค่ายหอ).

**Use it now: <https://kh-phat-randomizer.vercel.app>** (nothing to install)

It can make:

- **Groups (บ้าน)**: permanent teams for the whole camp, balanced by skill, gender, faculty and more
- **Rotation table (เวียนโครง)**: which Function (โครง) each group goes to each day
- **Night circles (วงคุย)**: small circles that change every night, so people keep meeting someone new

You can use only the parts you need. Everything runs in your own browser, and the list of names is never sent anywhere.

อ่านภาษาไทย: [README.th.md](README.th.md)

## How to run it on your own computer

You only need this if you want to change the code or use the app without the website.

1. Install an LTS version of [Node.js](https://nodejs.org), 22.13 or newer.
2. Get the code. Run this in a terminal, or click **Code → Download ZIP** on GitHub and unzip it:

   ```bash
   git clone https://github.com/KH-Club/KH-Phat-Randomizer.git
   cd KH-Phat-Randomizer
   ```

3. In a terminal in that folder, run:

   ```bash
   npm install      # first time only
   npm run dev
   ```

4. Open <http://localhost:3000>. To stop the app, press `Ctrl+C` in the terminal.

## How to use it

The app is in Thai, so the button names below are in Thai too.

1. **Prepare the list.** The app accepts an Excel file (`.xlsx`) with a sheet named `รายชื่อ`. Put the headers in the first row and one person in each row below. The columns can be in any order.
   - `ชื่อ` (name): required, and every name must be different
   - `บทบาท` (role): recommended
     - `ชาวค่าย` (camper) and `สตาฟฝ่าย` (Department staff) join a group
     - `สตาฟโครง` (Function staff) stay at their Function and do not join a group
   - `บ้าน` (group): leave it empty and the app fills it in. People who already have a group stay in it
   - `ทักษะ…` (skills): words are fine, such as `ไม่ได้เลย`, `พอได้`, `เก่ง`
   - Anything else you want to mix, such as `เพศ` (gender), `คณะ` (faculty) or `ชั้นปี` (year)

   For example, see the image below or [this `.xlsx` file](examples/example_input.xlsx):

   ![Example list in Excel: one person per row, with name, role, gender, group, faculty, year and skills](examples/example_input.png)

2. **Upload it** on the first page (`รายชื่อ`). Check that the app found the right name column, role column and staff roles.
3. **Make the groups** (`จัดกลุ่ม`). Set the number of groups, check the settings, then click `เริ่มจัดกลุ่ม`.
   - If you already have groups, click `นำเข้ากลุ่ม` to import them from an Excel file.
4. **Make the rotation table** (`เวียนโครง`). Set the days and Functions, then click `จัดตาราง`.
   - You can limit how many groups each Function takes, close a Function on some days, and stop a group from going to two certain Functions on consecutive days.
   - The app also tries to let every two groups meet at the same Function at least once. You can turn this off.
5. **Make the night circles** (`ตั้งค่าวงคุย`). Set the number of nights and people per circle, then click `เริ่มจัดวง`.
   - For each night, you can ask for staff in every circle and for staff to lead first.
   - If you made the rotation table, you can choose how much the app avoids putting people together who were already at the same Function.
6. **Adjust the result.** On the group and circle result pages:
   - To swap two people, click one and then the other, or drag one name onto the other. Green means the swap helps, and red means it breaks a rule.
   - Click the lock next to a name to keep that person there when you make the groups or circles again.
   - Click ☆ to choose a circle leader.
   - Click `↶ ย้อนกลับ` to undo.
7. **Download the result** with `ดาวน์โหลด Excel`. To continue later, upload this file again on the first page. Your settings are saved inside it.

If you find wrong data after everything is finished, use the last page (`ตรวจผล`). Correct the person there, and the app shows which rules are now broken and who to swap. Nobody moves until you choose a swap.

## Forbidden Pairs

- Forbidden pairs (`คู่ต้องห้าม`) are two people who should not be in the same group or circle, such as couples or siblings.
- Choose them on the settings pages, or add a sheet named `คู่ต้องห้าม` to your file with one pair in each row:

  | คนที่ 1 | คนที่ 2 |
  | --- | --- |
  | น้องมิ้นท์ | น้องต้น |

- The app tries very hard to keep them apart, but this is **not guaranteed** if there are too many rules. The result page shows any pair that is still together.

## Developing

Built with Next.js, React, TypeScript and Tailwind CSS.

```bash
npm run dev      # development server
npm test         # run the tests
npm run lint     # check the code
npm run build    # production build
```

- To use the app for another camp, change the camp name in `src/lib/config.ts`.
- Please do not commit files with real names to Git.
- For every setting, common problems and how the code works, see [docs/details.md](docs/details.md).

## Credits

Inspired by [group-randomizer](https://github.com/khajornritdacha/group-randomizer), made for Lohit Club. This app was rewritten from scratch.
