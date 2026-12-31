const mongoose = require("mongoose");
const accountModel = require("../models/account.model");
const userModel = require("../models/user.model");
const transactionModel = require("../models/transaction.model");
const ledgerModel = require("../models/ledger.model");

const TREASURY_EMAIL = "treasury@cashora.demo";
const WELCOME_AMOUNT = 20000.49;

async function createAccountController(req, res) {
    const session = await mongoose.startSession();
    let account;
    let welcomeCredited = false;
    let welcomeAlreadyClaimed = false;

    try {
        await session.withTransaction(async () => {
            welcomeCredited = false;
            welcomeAlreadyClaimed = false;
            const user = await userModel.findById(req.user._id)
                .select("+systemUser")
                .session(session);

            if (!user || user.systemUser) {
                const error = new Error("Only customer users can create personal accounts.");
                error.statusCode = 403;
                throw error;
            }

            // Serialize account creation for this customer so concurrent requests cannot claim the welcome transfer twice.
            await userModel.updateOne(
                { _id: user._id },
                { $inc: { __v: 1 } },
                { session }
            );

            const existingAccount = await accountModel.findOne({ user: user._id }).session(session);
            const [newAccount] = await accountModel.create(
                [{ user: user._id, currency: "INR" }],
                { session }
            );
            account = newAccount;

            if (!existingAccount) {
                const idempotencyKey = `CASHORA_WELCOME_${user._id}`;
                const existingWelcomeTransaction = await transactionModel.findOne({ idempotencyKey }).session(session);

                if (existingWelcomeTransaction) {
                    welcomeAlreadyClaimed = true;
                    return;
                }

                const treasuryUser = await userModel.findOne({ email: TREASURY_EMAIL })
                    .select("+systemUser")
                    .session(session);

                if (!treasuryUser || !treasuryUser.systemUser) {
                    const error = new Error("Cashora Treasury is not configured. Run scripts/setupTreasury.js first.");
                    error.statusCode = 503;
                    throw error;
                }

                const treasuryAccount = await accountModel.findOne({
                    user: treasuryUser._id,
                    status: "ACTIVE",
                    currency: "INR"
                }).session(session);

                if (!treasuryAccount) {
                    const error = new Error("Cashora Treasury account was not found or is inactive.");
                    error.statusCode = 503;
                    throw error;
                }

                // Lock the shared Treasury account during the balance check and ledger write.
                const treasuryLock = await accountModel.updateOne(
                    { _id: treasuryAccount._id, status: "ACTIVE" },
                    { $inc: { __v: 1 } },
                    { session }
                );

                if (treasuryLock.matchedCount !== 1) {
                    const error = new Error("Cashora Treasury is unavailable. Please try again.");
                    error.statusCode = 503;
                    throw error;
                }

                const treasuryBalance = await treasuryAccount.getBalance(session);
                if (Math.round(treasuryBalance * 100) < Math.round(WELCOME_AMOUNT * 100)) {
                    const error = new Error("Cashora Treasury has insufficient funds for the welcome transfer.");
                    error.statusCode = 409;
                    throw error;
                }

                const [transaction] = await transactionModel.create(
                    [{
                        fromAccount: treasuryAccount._id,
                        toAccount: account._id,
                        amount: WELCOME_AMOUNT,
                        idempotencyKey,
                        status: "PENDING"
                    }],
                    { session }
                );

                await ledgerModel.create(
                    [
                        {
                            account: treasuryAccount._id,
                            transaction: transaction._id,
                            amount: WELCOME_AMOUNT,
                            type: "DEBIT"
                        },
                        {
                            account: account._id,
                            transaction: transaction._id,
                            amount: WELCOME_AMOUNT,
                            type: "CREDIT"
                        }
                    ],
                    { session, ordered: true }
                );

                transaction.status = "COMPLETED";
                await transaction.save({ session });
                welcomeCredited = true;
            }
        });

        const balance = await account.getBalance();
        return res.status(201).json({
            message: welcomeCredited
                ? "Account created successfully. Cashora welcome funds were credited."
                : "Account created successfully.",
            account,
            balance,
            welcomeTransfer: {
                credited: welcomeCredited,
                alreadyClaimed: welcomeAlreadyClaimed,
                amount: welcomeCredited ? WELCOME_AMOUNT : 0,
                sender: welcomeCredited ? "Cashora Demo Treasury" : null
            }
        });
    } catch (error) {
        console.error("Account creation failed:", error);
        const statusCode = error.statusCode || (error.code === 11000 ? 409 : 500);
        return res.status(statusCode).json({
            message: error.code === 11000
                ? "This account operation was already processed. Refresh your accounts and try again."
                : error.message || "Account creation failed."
        });
    } finally {
        await session.endSession();
    }
}

async function getUserAccountsController(req, res) {
    try {
        const accounts = await accountModel.find({ user: req.user._id });
        res.status(200).json({ message: "User accounts retrieved successfully", accounts });
    } catch (error) {
        console.error("Get user accounts failed:", error);
        res.status(500).json({ message: "Unable to retrieve user accounts." });
    }
}

async function getAccountBalanceController(req, res) {
    try {
        const { accountId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(accountId)) {
            return res.status(400).json({ message: "Invalid account ID" });
        }

        const account = await accountModel.findOne({
            _id: accountId,
            user: req.user._id
        });

        if (!account) {
            return res.status(404).json({ message: "Account not found" });
        }

        const balance = await account.getBalance();
        return res.status(200).json({ message: "Account balance retrieved successfully", balance });
    } catch (error) {
        console.error("Get account balance failed:", error);
        return res.status(500).json({ message: "Unable to retrieve account balance." });
    }
}

async function getTreasuryAccountController(req, res) {
    try {
        const treasuryUser = await userModel.findOne({ email: TREASURY_EMAIL }).select("+systemUser");
        if (!treasuryUser || !treasuryUser.systemUser) {
            return res.status(404).json({ message: "Cashora Treasury is not configured." });
        }

        const treasuryAccount = await accountModel.findOne({
            user: treasuryUser._id,
            status: "ACTIVE",
            currency: "INR"
        });

        if (!treasuryAccount) {
            return res.status(404).json({ message: "Cashora Treasury account is unavailable." });
        }

        return res.status(200).json({
            treasury: {
                name: "Cashora Demo Treasury",
                accountId: treasuryAccount._id,
                currency: treasuryAccount.currency,
                status: treasuryAccount.status
            }
        });
    } catch (error) {
        console.error("Get Treasury account failed:", error);
        return res.status(500).json({ message: "Unable to retrieve Cashora Treasury details." });
    }
}

module.exports = {
    createAccountController,
    getUserAccountsController,
    getAccountBalanceController,
    getTreasuryAccountController
};
