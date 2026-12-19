const mongoose = require("mongoose");

const { Schema, model } = mongoose;

const otpSchema = new Schema(
    {
        user: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true
        },

        email: {
            type: String,
            required: true,
            lowercase: true,
            trim: true
        },

        purpose: {
            type: String,
            required: true,
            enum: [
                "email_verification",
                "password_reset"
            ],
            immutable: true
        },

        otpHash: {
            type: String,
            required: true,
            select: false,
            match: /^[a-fA-F0-9]{64}$/
        },

        attempts: {
            type: Number,
            default: 0,
            min: 0,
            max: 5,
            validate: Number.isInteger
        },

        expiresAt: {
            type: Date,
            required: true
        },

        isUsed: {
            type: Boolean,
            default: false
        },

        usedAt: {
            type: Date,
            default: null
        },

        lastSentAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);

otpSchema.pre("validate", function () {

    if (this.isUsed && !this.usedAt) {
        this.usedAt = new Date();
    }

    if (!this.isUsed) {
        this.usedAt = null;
    }

    if (
        this.isNew &&
        this.expiresAt &&
        this.expiresAt.getTime() <= Date.now()
    ) {
        this.invalidate(
            "expiresAt",
            "OTP expiration must be in the future"
        );
    }
});

otpSchema.set("toJSON", {
    transform: function (doc, ret) {
        delete ret.otpHash;
        return ret;
    }
});

otpSchema.index(
    { user: 1, purpose: 1 },
    { unique: true }
);

otpSchema.index(
    { expiresAt: 1 },
    { expireAfterSeconds: 0 }
);

module.exports = model("OTP", otpSchema);
