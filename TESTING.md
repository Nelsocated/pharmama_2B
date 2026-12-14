# How to Run the F1 Test Cases (copy-paste guide)

Use this together with our F1 test plan document (kept outside the repo; section 7 has the 30 test cases).
Every terminal needs `P` set first (the first line of A1, A2 and A3).
Each box below is one copy-paste. Run them in a macOS Terminal.

---

## 0. First-time setup (once per laptop)

Needs Node.js 22, npm and a local PostgreSQL server.
```bash
P=~/path/to/pharmama   # change to where you cloned the repo
createdb pharmama_test
cp "$P/backend/.env.example" "$P/backend/.env"
echo 'NEXT_PUBLIC_API_URL="http://localhost:4000"' > "$P/frontend/.env"
npm install --prefix "$P/backend" && npm install --prefix "$P/frontend"
```
Edit `backend/.env`:
- `DATABASE_POOLED_URL="postgresql://<your-mac-username>@localhost:5432/pharmama_test"`
- `JWT_SECRET` = any long random text (`openssl rand -hex 32`)
- `SEED_OWNER_PASSWORD` and `SEED_STAFF_PASSWORD` = your own passwords, 8+ characters

Then create the tables:
```bash
cd "$P/backend" && npx prisma migrate deploy
```
Never commit `.env`.

---

## A. Start of each testing day

### A1. Open Terminal 1 (backend) and paste:
```bash
P=~/path/to/pharmama   # change to where you cloned the repo
# free port 3000 and 4000 if anything is using them
lsof -ti tcp:3000 | xargs kill 2>/dev/null; lsof -ti tcp:4000 | xargs kill 2>/dev/null
cd "$P/backend" && npm run seed && npm run start:dev
```
Wait until you see `Nest application successfully started`. Leave this window open.

### A2. Open Terminal 2 (frontend) and paste:
```bash
P=~/path/to/pharmama   # change to where you cloned the repo
cd "$P/frontend" && npm run dev
```
Check it says `Local: http://localhost:3000`. If it says another port, something is still on 3000: press Ctrl+C, run A1's `lsof` line again, then repeat A2.

### A3. Open Terminal 3 (for seed, API and SQL commands) and paste:
```bash
P=~/path/to/pharmama   # change to where you cloned the repo
cd "$P/backend"
grep SEED .env
```
This shows the two test passwords. Accounts:
- Owner: `owner@pharmama.test`
- Staff: `staff@pharmama.test`

Then open **http://localhost:3000** in Chrome.

> Expiry dates in the test data are counted from the day you seed. Always run the seed again on a new day (A1 already does it).

---

## B. Reset test data ("Fresh seed")

Paste in Terminal 3 whenever a test case says "Fresh seed". Then reload Chrome.
```bash
cd "$P/backend" && npm run seed
```
This deletes all sales and logbook entries and reloads the 7 test products. It does not touch the accounts' passwords.

---

## C. Running a test case (every case)

1. Do the precondition (often: B, then sign in as the right account).
2. Follow the steps in the doc's table.
3. Compare with **Expected**.
4. Screenshot → save as `TC-xx.png` (Cmd+Shift+4).
5. Fill in **Actual** and **Pass/Fail**.
6. Failed? Add a row to the bug list (doc section 9).

"Check Stocks" = open the Stocks page and read the Quantity of the named batch.

Recommended order:

| Block | Cases | Seed |
|---|---|---|
| POS | TC-01 → TC-09 | Run B before **each** case |
| Refunds | TC-10 → TC-18 | Run B once, make each case's sale first |
| Audit | TC-19 → TC-24 | Run B once at the start |
| Roles/JWT | TC-25 → TC-30 | No seed needed |

---

## D. API commands (TC-11, TC-15, TC-16, TC-26, TC-27)

These replace Postman. Screenshot the terminal output as evidence.

### D1. Get tokens (paste once per Terminal 3 session)
```bash
cd "$P/backend"
set -a; . ./.env; set +a
API=http://localhost:4000
login() { curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"$1\",\"password\":\"$2\"}" | python3 -c 'import sys,json;print(json.load(sys.stdin)["access_token"])'; }
OWNER_TOKEN=$(login owner@pharmama.test "$SEED_OWNER_PASSWORD")
STAFF_TOKEN=$(login staff@pharmama.test "$SEED_STAFF_PASSWORD")
echo "owner token: ${OWNER_TOKEN:0:15}...  staff token: ${STAFF_TOKEN:0:15}..."
```
Both lines must show a token start. If one is empty, the server is not running (go to A1).

### D2. Set the sale ID
Read the sale's ID in Sales history: `#0012` means `12`.
```bash
SALE=12
```

### D3. TC-11 — Staff tries to refund (expect 403)
```bash
curl -s -w '\nHTTP %{http_code}\n' -X PATCH $API/transaction/$SALE/updateStatus \
  -H "Authorization: Bearer $STAFF_TOKEN" -H 'Content-Type: application/json' \
  -d '{"status":"REFUNDED"}'
```

### D4. TC-15 — Owner tries to refund a CANCELLED sale (expect 409)
Set `SALE` to the cancelled sale first (D2).
```bash
curl -s -w '\nHTTP %{http_code}\n' -X PATCH $API/transaction/$SALE/updateStatus \
  -H "Authorization: Bearer $OWNER_TOKEN" -H 'Content-Type: application/json' \
  -d '{"status":"REFUNDED"}'
```

### D5. TC-16 — Refund an already REFUNDED sale again, then try to cancel it (expect 409 twice)
Set `SALE` to the refunded sale first (D2).
```bash
for S in REFUNDED CANCELLED; do
  echo "--- $S"
  curl -s -w '\nHTTP %{http_code}\n' -X PATCH $API/transaction/$SALE/updateStatus \
    -H "Authorization: Bearer $OWNER_TOKEN" -H 'Content-Type: application/json' \
    -d "{\"status\":\"$S\"}"
done
```

### D6. TC-26 — Staff on Owner-only routes (expect 403 three times)
```bash
echo "audit-log:      $(curl -s -o /dev/null -w '%{http_code}' $API/audit-log -H "Authorization: Bearer $STAFF_TOKEN")"
echo "sales/overview: $(curl -s -o /dev/null -w '%{http_code}' $API/sales/overview -H "Authorization: Bearer $STAFF_TOKEN")"
echo "POST /users:    $(curl -s -o /dev/null -w '%{http_code}' -X POST $API/users -H "Authorization: Bearer $STAFF_TOKEN" -H 'Content-Type: application/json' -d '{"name":"X","email":"x@pharmama.test","password":"abcdefgh"}')"
psql pharmama_test -c "SELECT count(*) AS x_user_created FROM \"User\" WHERE email='x@pharmama.test';"
```
Expected: `403`, `403`, `403`, and `x_user_created` = `0`.

### D7. TC-27 — No token and altered token (expect 401 twice)
```bash
echo "no token:      $(curl -s -o /dev/null -w '%{http_code}' $API/transaction)"
echo "altered token: $(curl -s -o /dev/null -w '%{http_code}' $API/transaction -H "Authorization: Bearer ${STAFF_TOKEN%?}X")"
```
Step 3 of TC-27 is in Chrome: DevTools (Cmd+Opt+I) › Application › Local Storage › `http://localhost:3000` › change one character of `token` › reload the page.

---

## E. TC-30 — Deactivated account (SQL)

### E1. Deactivate Staff (step 1)
```bash
psql pharmama_test -c "UPDATE \"User\" SET \"isActive\" = false WHERE email = 'staff@pharmama.test';"
```
Now do steps 2 and 3 in Chrome.

### E2. Reactivate Staff (step 4 — do not skip)
```bash
psql pharmama_test -c "UPDATE \"User\" SET \"isActive\" = true WHERE email = 'staff@pharmama.test';"
```
(Running the seed, section B, also reactivates Staff.)

---

## F. Useful checks

### See current batch quantities (backs up "Check Stocks")
```bash
psql pharmama_test -c "SELECT p.name, s.\"batchNumber\", s.quantity, s.\"expiryDate\"::date FROM \"Stock\" s JOIN \"Product\" p ON p.id = s.\"productId\" ORDER BY p.name, s.\"expiryDate\";"
```

### See all sales and their status
```bash
psql pharmama_test -c "SELECT id, status, \"totalAmount\", \"handledBy\", \"createdAt\" FROM \"Transaction\" ORDER BY id;"
```

### See the logbook entries
```bash
psql pharmama_test -c "SELECT a.id, u.name, a.action, a.entity, a.\"entityId\", a.changes, a.\"createdAt\" FROM \"AuditLog\" a JOIN \"User\" u ON u.id = a.\"userId\" ORDER BY a.id;"
```

Use these only to double-check. The test result is what the app's screens show.

---

## G. End of the day

Press **Ctrl+C** in Terminal 1 and Terminal 2. That stops both servers.

---

## H. Git (only if you change code or the seed)

The test plan folder `f1-docs/` is ignored by git, so it never gets committed.
```bash
cd "$P"
git status                      # f1-docs/ and .env must NOT appear
git add <changed files>
git commit -m "Describe the change"
git push fork f1-test-design
```

Move the `f1` tag to the latest commit (only before submission, if you made new commits):
```bash
cd "$P"
git tag -fa f1 -m "Formative 1: test plan and design (subteam 2B)"
git push fork f1 --force
```
Never push to `main`.

---

## I. If something goes wrong

| Problem | Fix |
|---|---|
| Login says a network error or nothing happens | Frontend is not on port 3000. Stop it (Ctrl+C), run A1's `lsof` line, start A2 again |
| `npm run seed` says "Refusing to seed" | `backend/.env` points to a non-local database. Fix `DATABASE_POOLED_URL` to `localhost` |
| `npm run seed` says it can't connect | PostgreSQL is not running: `brew services start postgresql@15` |
| D1 shows an empty token | Backend is not running, or the password in `.env` changed. Run A1 again |
| Staff can't sign in at all | Staff was left deactivated after TC-30. Run E2 |
| Ceelin (expires today) can be sold | You are testing before 8:00 AM Manila time. Record the time in TC-04's Actual result |
