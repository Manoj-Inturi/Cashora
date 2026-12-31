const mongoose = require("mongoose");

function connectDB() {
    return mongoose.connect(process.env.MONGO_URL)
    .then(() => {
        console.log("MongoDB connected successfully");
    })
    .catch((err) => {
        console.error("MongoDB connection error:", err);
        throw err;
    });
}

module.exports = connectDB;
