# Cashora — Local Demo and Deployment

Cashora is a React/Vite banking demonstration frontend connected to the supplied Express/MongoDB backend. The supplied screen design and styling are retained; changes are limited to account creation, welcome-credit processing, treasury visibility, transaction history, server startup configuration, and setup instructions.

> **Demo-only funds:** The ₹10,00,000 Treasury opening amount and ₹20,000.49 welcome credit are simulated demo ledger entries. They are not real deposits, stored-value funds, or a payment service. Do not use this project to hold or move real money.

## What is included

- Registration and login using the existing JWT authentication.
- Customer bank account creation. The first account for each newly registered customer receives one ₹20,000.49 welcome transfer from Cashora Demo Treasury.
- A one-time idempotency key per customer and MongoDB transactions for the welcome transfer. The Treasury account is write-locked during the balance check so simultaneous welcome transfers cannot overspend it.
- Double-entry ledger entries: Treasury debit and customer credit. Account balances are still calculated from the ledger.
- Treasury account ID is visible in the Transfer Money screen so customers can send a test transfer back to the Treasury.
- Transaction history for a customer's own accounts (up to the latest 100 transactions).
- Gmail OAuth remains optional. If email credentials are not configured, the email service logs delivery errors but does not block registration or transfers.
- Vite `/api` proxy for local development and a same-origin Vercel API bridge for deployment.

## Project layout

```text
Cashora-React/
├── backend/
│   └── Banking-Application-Backend-main/
│       ├── .env.example
│       ├── scripts/setupTreasury.js
│       └── src/
├── frontend/
│   ├── api/bridge.js
│   ├── src/main.jsx
│   ├── src/style.css
│   ├── .env.example
│   ├── vite.config.js
│   └── vercel.json
└── README.md
```

## Requirements

- Node.js 20 or newer (Node.js 22 LTS is recommended).
- npm.
- MongoDB Atlas or another MongoDB replica set deployment. MongoDB transactions are required for transfers; a standalone local MongoDB server is not sufficient.

## 1. Configure MongoDB

1. Create or open a MongoDB Atlas cluster.
2. Create a database user and password.
3. In Network Access, allow your development machine. For a temporary demo deployment, you may use `0.0.0.0/0`; restrict this when possible.
4. Select Connect → Drivers and copy the connection string.
5. URL-encode any special characters in the database password before placing it in the URI.

## 2. Configure the backend `.env`

Open a PowerShell terminal in the project root (`Cashora-React`) and run:

```powershell
Copy-Item .\backend\Banking-Application-Backend-main\.env.example .\backend\Banking-Application-Backend-main\.env
```

Edit `backend/Banking-Application-Backend-main/.env`:

```env
MONGO_URL=mongodb+srv://YOUR_DB_USER:YOUR_URL_ENCODED_PASSWORD@YOUR_CLUSTER.mongodb.net/cashora?retryWrites=true&w=majority
JWT_SECRET=PASTE_A_LONG_RANDOM_SECRET_HERE
PORT=3000
```

Generate a JWT secret with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Copy the generated value into `JWT_SECRET`. Keep `.env` private and never commit it. The email variables can remain commented out until Gmail is configured.

## 3. Install backend dependencies

From the project root:

```powershell
cd .\backend\Banking-Application-Backend-main
npm install
```

## 4. Set up Cashora Demo Treasury

Still inside `backend/Banking-Application-Backend-main`, run:

```powershell
node .\scripts\setupTreasury.js
```

The script creates (or reuses) two protected system users and their INR accounts, then records one ₹10,00,000.00 opening transaction with matching debit and credit ledger entries. It uses the idempotency key `CASHORA_TREASURY_OPENING_V1`, so rerunning the script does not fund the same Treasury twice.

Successful first run prints the Treasury account ID and opening balance. A later run prints that Treasury is already initialized and its current balance. The current balance may be lower than ₹10,00,000.00 after customer welcome credits or test transfers.

**Important:** Do not delete the Treasury system-user documents, Treasury account, opening transaction, or ledger entries in MongoDB Compass. If only the system-user documents were deleted but the original system accounts and opening transaction remain, the setup script can re-link those two orphaned system accounts to the recreated Treasury/Capital users. If an account or the opening transaction itself was deleted, the script stops rather than guessing or creating a second opening balance; inspect the database before changing ledger records.

## 5. Start the backend locally

Open Terminal A, from the project root:

```powershell
cd .\backend\Banking-Application-Backend-main
npm start
```

Expected output:

```text
MongoDB connected successfully
Server is running on port 3000
```

Check `http://localhost:3000/` in your browser. It should display `Welcome to the Banking API`. Keep this terminal running.

## 6. Configure and start React

Open Terminal B, from the project root:

```powershell
cd .\frontend
Copy-Item .env.example .env.local
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173`. The frontend calls relative `/api/...` paths; Vite forwards them to `http://localhost:3000`. If your backend uses another local port, update `BACKEND_PROXY_TARGET` in `frontend/.env.local` and restart Vite.

Before deployment, open a third terminal and verify the production bundle locally:

```powershell
cd .\frontend
npm run build
npm run preview
```

Vite prints a preview URL (normally `http://localhost:4173`). Open it and repeat the registration/account/transfer checks below while the backend is running.

## 7. Test the full local flow

1. Confirm the backend terminal shows `MongoDB connected successfully`; `http://localhost:3000/` should return `Welcome to the Banking API`.
2. Open Cashora and register with a new email address that is not already in the database.
3. The registration creates a customer and signs them in. Gmail is not required.
4. On the dashboard, choose **Open account**.
5. The first personal account is created and receives ₹20,000.49 from Cashora Demo Treasury. The dashboard balance should show ₹20,000.49.
6. Open **Transactions**. You should see `Cashora Welcome Transfer` with type `Credit` and status `COMPLETED`.
7. Open **Transfer Money**. The Cashora Demo Treasury account ID appears in the recipient helper. Choose your account, click **Use Treasury**, enter an amount (for example ₹1.00), review and confirm.
8. The customer balance should decrease by the sent amount, Treasury should receive it, and the debit should appear in transaction history.
9. Register a second new customer and create their first account. They should receive their own ₹20,000.49 welcome transfer.
10. Create a second account for the first customer. It should not receive another welcome transfer.

The first welcome transfer is tied to a customer's user ID, not to a browser session. Refreshing, logging out, or signing in again does not grant it again.

## 8. Deploy backend to Render

Create a Render Web Service connected to this repository. Set:

- **Root Directory:** `backend/Banking-Application-Backend-main`
- **Build Command:** `npm install`
- **Start Command:** `npm start`

Add these Render Environment Variables:

```env
MONGO_URL=your_production_mongodb_connection_string
JWT_SECRET=a_different_long_random_secret_for_production
```

Render supplies `PORT` automatically. The backend now listens on `process.env.PORT` and waits for MongoDB to connect before accepting requests. Run `node scripts/setupTreasury.js` once against the production database from a trusted local terminal with the production `.env` values, before allowing customers to register. Do not expose the seed script as a public HTTP endpoint.

Test the Render service root URL; it should display `Welcome to the Banking API`.

## 9. Deploy frontend to Vercel

Create a Vercel project with:

- **Root Directory:** `frontend`
- **Framework:** Vite
- **Build Command:** `npm run build`
- **Output Directory:** `dist`

In Vercel → Settings → Environment Variables, add:

```env
BACKEND_URL=https://YOUR-RENDER-SERVICE.onrender.com
```

Use the backend origin only: no `/api` suffix and no trailing slash. Redeploy after adding it. `frontend/api/bridge.js` forwards the same-origin `/api` requests to Render. The browser does not call Render directly, so the supplied backend does not need permissive CORS settings.

## API endpoints used by the frontend

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Register customer |
| POST | `/api/auth/login` | Sign in |
| POST | `/api/auth/logout` | Sign out |
| POST | `/api/accounts/` | Create account and issue one-time welcome transfer on the first account |
| GET | `/api/accounts/` | List customer's accounts |
| GET | `/api/accounts/balance/:accountId` | Get ledger-derived balance |
| GET | `/api/accounts/treasury` | Return the demo Treasury destination ID to authenticated customers |
| GET | `/api/transactions/` | List latest 100 transactions involving customer's accounts |
| POST | `/api/transactions/` | Transfer money between accounts |

## Troubleshooting

- **`Cannot find module 'dotenv'`:** run `npm install` from inside `backend/Banking-Application-Backend-main`, not the parent `backend` folder.
- **MongoDB connection error:** verify `MONGO_URL`, URL-encode special password characters, and check Atlas Network Access.
- **Transactions not supported / replica set error:** use MongoDB Atlas or a MongoDB replica set; transactions do not work on a standalone MongoDB server.
- **Treasury not found:** run `node scripts/setupTreasury.js` from the backend folder and check MongoDB Compass for the `treasury@cashora.demo` system user and its INR account.
- **Registration button appears stuck:** check the backend terminal and browser Network panel. The form clears validation errors when the email changes and re-enables the submit button after a response.
- **Vercel reports `BACKEND_URL is not configured`:** add the environment variable to the Vercel project and redeploy.
- **Email OAuth errors:** expected while Gmail is not configured; email delivery is optional and does not block account registration.

## Notes

- The backend remains Express + Mongoose; account balances are still derived from immutable ledger entries.
- The account, transaction, ledger, and user model schemas were not changed for the welcome-credit feature.
- The welcome credit is a simulated demo transfer from the Treasury ledger, not a real-world bank deposit.
- The app is a development/demo project, not production banking software. A real financial service requires security review, audit controls, KYC/AML processes, regulatory approvals, and independent testing.
