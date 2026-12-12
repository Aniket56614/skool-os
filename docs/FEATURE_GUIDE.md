# Question bank, verified pickup and message languages

The three features run inside the same Skool OS application and share its normal login, school isolation and role permissions. Open each link in a separate tab to use them alongside each other.

| Feature | Local page | Who can use it |
| --- | --- | --- |
| Question bank | <http://127.0.0.1:3000/question-bank> | Teachers for their assigned class/subject combinations; examination managers for the school |
| Student pickup | <http://127.0.0.1:3000/pickup> | Parents for their linked active children; school leadership and HR for office authorisation and gate verification |
| Message languages | <http://127.0.0.1:3000/communication/languages> | Signed-in users set their own preference; school managers approve translations |

## Local demonstration

The running environment uses a new, isolated PostgreSQL database named `skool_demo`, listening on `127.0.0.1:54329`. It contains fictional Demo School records. It does not use a hosted school database. The local messaging provider logs instead of sending WhatsApp or SMS.

Sign in at <http://127.0.0.1:3000/login>:

- Principal: `meera.kapoor@demo-school.local`
- Teacher: `arjun.mehta@demo-school.local`
- Parent: `parent1@demo-school.local`
- Password for these local seeded accounts: `Demo@12345`

Browser tabs share the signed-in account. Changing accounts in one tab changes the session used by the other tabs. Use the principal account to explore all three pages together. Sample questions are available under **Class 1 → Computer Science**. Other class/subject combinations start empty until questions are added.

## 4. Teacher question bank

1. Open **Academics → Question Bank**. Choose a class and subject.
2. Select **Add question**. Enter a chapter, difficulty, positive mark value, question text and answer/marking guidance. Save.
3. Filter by chapter or difficulty. Tick questions to include in a paper; the draft shows the question count and total marks.
4. Enter a paper title and duration, then select **Save and review paper**.
5. The saved paper opens as a **Student copy**, without answers. Select **Print / Save as PDF** and choose the browser's printer or PDF destination.
6. Select **Teacher answer key** for a clearly labelled copy with answers. Switch back to **Student copy** before distributing a paper to students.
7. Return to the bank to reopen saved papers. Teachers can edit/archive their own questions; examination managers can manage school questions. Saved papers retain their original question and answer snapshots.

Teachers use the existing examination assignment scope: their timetable subjects or classes where they are class teacher. Parents and students cannot access question banks, paper drafts or answer keys. The bank loads the latest 500 accessible active questions and the latest 20 saved papers in this first version.

## 5. Verified student pickup

### Parent

1. Open **Operations → Student Pickup**.
2. Choose your child, enter the collector's full name and their relationship to the child, then select **Create pickup pass**.
3. Share the displayed **8-digit code** privately with the named collector. The raw code is displayed only on creation; the database stores an HMAC instead.
4. The pass expires after 15 minutes. A replacement revokes previous pending passes for that child. Use **Revoke pass** to withdraw authorisation before collection.

### School office and gate staff

1. Find the student by name or admission number. The list shows up to 50 active matches.
2. For an office-issued pass, record how the guardian authorised the collector. Do not enter identity document numbers.
3. At the gate, enter the collector's code and select **Verify code**.
4. Compare the named collector and student with the actual people and the school's identification procedure. Tick the identity confirmation only after completing that check.
5. Select **Confirm handover**. The school records the staff member and time, consumes the pass and creates a parent notification.
6. The pass cannot be reused. Expired, revoked, incorrect and already-used codes are refused. Competing confirmation requests cannot both consume the same pass.

Pass creation, revocation and handover are audited. Code checks are rate limited per account. Gate verification requires an authorised staff role; a parent can create/revoke authorisations for linked children but cannot confirm a school handover.

This version uses manual codes and staff identity checks. It does not include a camera scanner, biometric verification or automatic release of a student.

## 6. Hindi and Marathi message preferences

1. Open **Communication → Message Languages**.
2. Choose **Preferred language** and select **Save language preference**. This is your own preference; a parent's setting also updates their linked guardian profile for future notifications.
3. In **Template preview**, select an event and language. These examples use explicitly fictional sample values.
4. School managers review all four template types in each language: absence, fee reminder, overdue fee balance and pickup confirmation. Confirm the review and choose **Approve this language**.
5. Supported future notifications use the recipient's preference in their in-app snapshot and, when enabled, the outside delivery queue. Without approval, the message falls back to English. Existing messages keep their original language.
6. Choose **Create test in my inbox**, then **Open my notifications**, to try a translated message without sending a WhatsApp or SMS.

Translations are fixed templates with the actual source names, dates and amounts inserted unchanged. Free-form notices, chat messages, fee receipts and other unsupported message types keep their original text. This does not translate the application interface.

Live WhatsApp/SMS delivery still uses the existing sender configuration, school event switches, recipient opt-outs and delivery limits in **Messaging & Payments**. Pickup confirmations are off for outside delivery by default. The local demo uses the console provider and does not contact real families.

## Restart the local demonstration

Keep the database running in one terminal:

```powershell
npm.cmd run demo:db
```

In a second terminal, start the application:

```powershell
npm.cmd run dev -- --hostname 127.0.0.1 --port 3000
```

The database helper creates an ignored local environment file only if one does not already exist and refuses to use a non-demo database. On a fresh local database, apply existing migrations and seed the demo before opening the application:

```powershell
npm.cmd run db:deploy
npm.cmd run db:seed:demo
npm.cmd run demo:features
```

For another environment, use its normal database configuration and apply the new migration with `npm run db:deploy` before deploying the code. The feature-demo seed refuses hosted databases.
