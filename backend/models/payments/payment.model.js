const mongoose = require("mongoose");
const { randomUUID } = require("crypto");

const paymentSchema = new mongoose.Schema(
    {
        paymentNumber: {
            type: String,
            required: true,
            unique: true,
            immutable: true,
            default: () => `PAY-${randomUUID().toUpperCase()}`
        },

        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            required: true,
            immutable: true
        },

        buyer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        seller: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        amount: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isSafeInteger
        },

        currency: {
            type: String,
            enum: ["INR"],
            default: "INR"
        },

        paymentMethod: {
            type: String,
            enum: [
                "upi",
                "card",
                "net_banking",
                "bank_transfer",
                "cod"
            ],
            required: true
        },

        paymentGateway: {
            type: String,
            enum: [
                "razorpay",
                "stripe",
                "cashfree",
                "manual"
            ],
            required: true
        },

        gatewayOrderId: {
            type: String,
            trim: true
        },

        gatewayPaymentId: {
            type: String,
            trim: true
        },

        transactionId: {
            type: String,
            trim: true
        },

        idempotencyKey: {
            type: String,
            required: true,
            unique: true,
            immutable: true,
            default: () => randomUUID()
        },

        status: {
            type: String,
            enum: [
                "pending",
                "processing",
                "authorized",
                "paid",
                "failed",
                "cancelled",
                "partially_refunded",
                "refunded"
            ],
            default: "pending"
        },

        isVerified: {
            type: Boolean,
            default: false
        },

        verifiedAt: {
            type: Date,
            default: null
        },

        paidAt: {
            type: Date,
            default: null
        },

        failureCode: {
            type: String,
            trim: true
        },

        failureReason: {
            type: String,
            trim: true,
            maxlength: 500
        },

        refundedAmount: {
            type: Number,
            min: 0,
            default: 0,
            validate: Number.isSafeInteger
        },

        refunds: [{
            refundId: {
                type: String,
                required: true,
                default: () => randomUUID()
            },

            gatewayRefundId: {
                type: String,
                trim: true
            },

            amount: {
                type: Number,
                required: true,
                min: 1,
                validate: Number.isSafeInteger
            },

            reason: {
                type: String,
                trim: true,
                maxlength: 500
            },

            status: {
                type: String,
                enum: [
                    "pending",
                    "processing",
                    "completed",
                    "failed"
                ],
                default: "pending"
            },

            requestedAt: {
                type: Date,
                default: Date.now
            },

            completedAt: {
                type: Date,
                default: null
            }
        }]
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Validate payment details

paymentSchema.pre("validate", function () {

    if (
        this.buyer &&
        this.seller &&
        this.buyer.equals(this.seller)
    ) {
        this.invalidate(
            "buyer",
            "Buyer and seller cannot be the same user"
        );
    }

    if (
        this.paymentMethod === "cod" &&
        this.paymentGateway !== "manual"
    ) {
        this.invalidate(
            "paymentGateway",
            "COD requires manual payment processing"
        );
    }

    // Calculate completed refunds

    this.refundedAmount = this.refunds
        .filter(refund => refund.status === "completed")
        .reduce(
            (total, refund) => total + refund.amount,
            0
        );

    if (this.refundedAmount > this.amount) {
        this.invalidate(
            "refundedAmount",
            "Refund cannot exceed payment amount"
        );
    }

    if (
        ["paid", "partially_refunded", "refunded"]
            .includes(this.status) &&
        !this.isVerified
    ) {
        this.invalidate(
            "isVerified",
            "Payment verification is required"
        );
    }

    if (
        this.status === "refunded" &&
        this.refundedAmount !== this.amount
    ) {
        this.invalidate(
            "status",
            "Full refund amount is required"
        );
    }

    if (
        this.status === "partially_refunded" &&
        (
            this.refundedAmount <= 0 ||
            this.refundedAmount >= this.amount
        )
    ) {
        this.invalidate(
            "status",
            "Invalid partial refund amount"
        );
    }
});


// Calculate net paid amount

paymentSchema.virtual("netPaidAmount").get(function () {

    if (
        !this.isVerified ||
        !["paid", "partially_refunded", "refunded"]
            .includes(this.status)
    ) {
        return 0;
    }

    return this.amount - this.refundedAmount;
});


paymentSchema.set("toJSON", { virtuals: true });
paymentSchema.set("toObject", { virtuals: true });


// Database indexes

paymentSchema.index({
    order: 1,
    status: 1
});

paymentSchema.index({
    buyer: 1,
    createdAt: -1
});

paymentSchema.index({
    seller: 1,
    createdAt: -1
});

paymentSchema.index({
    status: 1,
    createdAt: -1
});


// Prevent duplicate gateway transactions

paymentSchema.index(
    {
        paymentGateway: 1,
        gatewayPaymentId: 1
    },
    {
        unique: true,
        partialFilterExpression: {
            gatewayPaymentId: { $type: "string" }
        }
    }
);


// Export Payment Model

module.exports = mongoose.model(
    "Payment",
    paymentSchema
);