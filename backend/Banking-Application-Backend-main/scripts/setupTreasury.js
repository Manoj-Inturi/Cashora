require("dotenv").config();

const crypto = require("crypto");
const mongoose = require("mongoose");
const userModel = require("../src/models/user.model");
const accountModel = require("../src/models/account.model");
const transactionModel = require("../src/models/transaction.model");
const ledgerModel = require("../src/models/ledger.model");

const TREASURY_EMAIL = "treasury@cashora.demo";
const CAPITAL_EMAIL = "opening-capital@cashora.demo";
const OPENING_AMOUNT = 1000000.00;
const OPENING_KEY = "CASHORA_TREASURY_OPENING_V1";

async function findOrCreateSystemUser(email, name) {
    let user = await userModel.findOne({ email }).select("+systemUser");

    if (user) {
        if (!user.systemUser) {
            throw new Error(`${email} already exists but is not marked as a system user.`);
        }
        return user;
    }

    return userModel.create({
        name,
        email,
        password: crypto.randomBytes(48).toString("hex"),
        systemUser: true
    });
}

async function findOrCreateAccount(userId) {
    let account = await accountModel.findOne({ user: userId, currency: "INR" });
    if (!account) {
        account = await accountModel.create({ user: userId, currency: "INR", status: "ACTIVE" });
    }
    if (account.status !== "ACTIVE") {
        throw new Error(`System account ${account._id} is not ACTIVE.`);
    }
    return account;
}

async function restoreSystemAccountOwner(account, systemUser, expectedEmail) {
    const currentOwner = await userModel.findById(account.user).select("+systemUser");

    if (!currentOwner) {
        await accountModel.updateOne(
            { _id: account._id },
            { $set: { user: systemUser._id } }
        );
        account.user = systemUser._id;
        console.log(`Restored orphaned ${expectedEmail} account ownership.`);
        return;
    }

    if (currentOwner.email !== expectedEmail || !currentOwner.systemUser) {
        throw new Error(`Account ${account._id} is not owned by the expected system user ${expectedEmail}.`);
    }
}

async function setupTreasury() {
    if (!process.env.MONGO_URL) {
        throw new Error("MONGO_URL is missing from the backend .env file.");
    }

    await mongoose.connect(process.env.MONGO_URL);
    console.log("Connected to MongoDB");

    const treasuryUser = await findOrCreateSystemUser(TREASURY_EMAIL, "Cashora Demo Treasury");
    const capitalUser = await findOrCreateSystemUser(CAPITAL_EMAIL, "Cashora Opening Capital");

    const existingOpeningTransaction = await transactionModel.findOne({ idempotencyKey: OPENING_KEY });
    if (existingOpeningTransaction) {
        const treasuryAccount = await accountModel.findById(existingOpeningTransaction.toAccount);
        const capitalAccount = await accountModel.findById(existingOpeningTransaction.fromAccount);
        if (!treasuryAccount || !capitalAccount) {
            throw new Error("The opening transaction exists but one of its account documents was deleted. Stop and inspect the database before changing the ledger.");
        }

        await restoreSystemAccountOwner(treasuryAccount, treasuryUser, TREASURY_EMAIL);
        await restoreSystemAccountOwner(capitalAccount, capitalUser, CAPITAL_EMAIL);

        const matchesAccounts = existingOpeningTransaction.fromAccount.equals(capitalAccount._id)
            && existingOpeningTransaction.toAccount.equals(treasuryAccount._id)
            && existingOpeningTransaction.status === "COMPLETED"
            && Math.round(existingOpeningTransaction.amount * 100) === Math.round(OPENING_AMOUNT * 100);

        const entries = await ledgerModel.find({ transaction: existingOpeningTransaction._id });
        const hasCapitalDebit = entries.some((entry) => entry.account.equals(capitalAccount._id)
            && entry.type === "DEBIT" && Math.round(entry.amount * 100) === Math.round(OPENING_AMOUNT * 100));
        const hasTreasuryCredit = entries.some((entry) => entry.account.equals(treasuryAccount._id)
            && entry.type === "CREDIT" && Math.round(entry.amount * 100) === Math.round(OPENING_AMOUNT * 100));

        if (!matchesAccounts || !hasCapitalDebit || !hasTreasuryCredit) {
            throw new Error(
                "An opening transaction already exists but does not match the current Treasury accounts. "
                + "Do not fund again: inspect the system-user, account, transaction and ledger documents in MongoDB Compass first."
            );
        }

        const balance = await treasuryAccount.getBalance();
        console.log("Cashora Treasury is already initialized.");
        console.log("Treasury account:", treasuryAccount._id.toString());
        console.log("Current Treasury balance: ₹" + balance.toFixed(2));
        return;
    }

    const treasuryAccount = await findOrCreateAccount(treasuryUser._id);
    const capitalAccount = await findOrCreateAccount(capitalUser._id);
    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            const [transaction] = await transactionModel.create(
                [{
                    fromAccount: capitalAccount._id,
                    toAccount: treasuryAccount._id,
                    amount: OPENING_AMOUNT,
                    idempotencyKey: OPENING_KEY,
                    status: "PENDING"
                }],
                { session }
            );

            await ledgerModel.create(
                [
                    {
                        account: capitalAccount._id,
                        transaction: transaction._id,
                        amount: OPENING_AMOUNT,
                        type: "DEBIT"
                    },
                    {
                        account: treasuryAccount._id,
                        transaction: transaction._id,
                        amount: OPENING_AMOUNT,
                        type: "CREDIT"
                    }
                ],
                { session, ordered: true }
            );

            transaction.status = "COMPLETED";
            await transaction.save({ session });
        });

        const balance = await treasuryAccount.getBalance();
        console.log("\nCashora Treasury created successfully!");
        console.log("------------------------------------");
        console.log("Treasury:", TREASURY_EMAIL);
        console.log("Treasury account:", treasuryAccount._id.toString());
        console.log("Opening balance: ₹" + balance.toFixed(2));
        console.log("------------------------------------");
    } finally {
        await session.endSession();
    }
}

setupTreasury()
    .catch((error) => {
        console.error("Treasury setup failed:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.disconnect();
    });
