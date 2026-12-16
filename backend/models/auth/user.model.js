const mongoose = require("mongoose");
const bcrypt = require("bcrypt");

const userSchema = new mongoose.Schema(
    {
        fullName: {
            type: String,
            required: [true, "Full name is required"],
            trim: true,
            minlength: 3,
            maxlength: 100
        },

        email: {
            type: String,
            required: [true, "Email is required"],
            unique: true,
            lowercase: true,
            trim: true,
            match: [
                /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                "Please enter a valid email"
            ]
        },

        phone: {
            type: String,
            required: [true, "Phone number is required"],
            unique: true,
            trim: true,
            match: [
                /^[6-9]\d{9}$/,
                "Please enter a valid Indian mobile number"
            ]
        },

        password: {
            type: String,
            required: [true, "Password is required"],
            minlength: 8,
            select: false,
            validate: {
                validator: function (value) {
                    return Buffer.byteLength(value, "utf8") <= 72;
                },
                message: "Password must not exceed 72 bytes"
            }
        },

        role: {
            type: String,
            enum: ["farmer", "buyer", "fpo", "admin"],
            required: true
        },

        profileImage: {
            type: String,
            default: null
        },

        isEmailVerified: {
            type: Boolean,
            default: false
        },

        isPhoneVerified: {
            type: Boolean,
            default: false
        },

        isActive: {
            type: Boolean,
            default: true
        },

        isBlocked: {
            type: Boolean,
            default: false
        },

        lastLogin: {
            type: Date,
            default: null
        },

        passwordChangedAt: {
            type: Date,
            default: null
        },

        deletedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true,
        versionKey: false,

        toJSON: {
            transform: function (doc, ret) {
                delete ret.password;
                return ret;
            }
        }
    }
);


// Database indexes

userSchema.index({ role: 1, isActive: 1 });


// Hash password before saving

userSchema.pre("save", async function () {

    if (!this.isModified("password")) {
        return;
    }

    this.password = await bcrypt.hash(this.password, 12);

    if (!this.isNew) {
        this.passwordChangedAt = new Date();
    }
});


// Compare password during login

userSchema.methods.comparePassword = async function (
    enteredPassword
) {
    return bcrypt.compare(
        enteredPassword,
        this.password
    );
};


// Create and export User Model

const User = mongoose.model("User", userSchema);

module.exports = User;