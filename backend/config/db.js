const mongoose = require("mongoose");

const connectDB = async () => {
    try {
        if (!process.env.MONGO_URL) {
            throw new Error("MONGO_URL is missing in .env");
        }

        const conn = await mongoose.connect(
            process.env.MONGO_URL,
            {
                dbName: "kisan_connect"
            }
        );

        console.log("MongoDB Connected Successfully!");
        console.log(`Database Host: ${conn.connection.host}`);
        console.log(`Database Name: ${conn.connection.name}`);

    } catch (error) {
        console.error("MongoDB Connection Error:", error.message);
        process.exit(1);
    }
};

module.exports = connectDB;