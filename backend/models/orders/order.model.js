const mongoose = require("mongoose");
const { randomUUID } = require("crypto");

const orderSchema = new mongoose.Schema(
    {
        orderNumber: {
            type: String,
            required: true,
            unique: true,
            immutable: true,
            default: () => `KC-${randomUUID().toUpperCase()}`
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

        sellerType: {
            type: String,
            enum: ["farmer", "fpo"],
            required: true
        },

        orderType: {
            type: String,
            enum: ["direct", "negotiated"],
            default: "direct"
        },

        offer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Offer",
            default: null
        },

        subtotal: {
            type: Number,
            required: true,
            min: 1,
            validate: Number.isSafeInteger
        },

        deliveryCharge: {
            type: Number,
            min: 0,
            default: 0,
            validate: Number.isSafeInteger
        },

        platformFee: {
            type: Number,
            min: 0,
            default: 0,
            validate: Number.isSafeInteger
        },

        taxAmount: {
            type: Number,
            min: 0,
            default: 0,
            validate: Number.isSafeInteger
        },

        discountAmount: {
            type: Number,
            min: 0,
            default: 0,
            validate: Number.isSafeInteger
        },

        totalAmount: {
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

        deliveryMethod: {
            type: String,
            enum: [
                "self_pickup",
                "seller_delivery",
                "third_party_delivery"
            ],
            required: true
        },

        deliveryAddress: {
            recipientName: {
                type: String,
                trim: true
            },

            phone: {
                type: String,
                match: /^[6-9]\d{9}$/
            },

            addressLine: {
                type: String,
                trim: true
            },

            city: {
                type: String,
                trim: true
            },

            district: {
                type: String,
                trim: true
            },

            state: {
                type: String,
                trim: true
            },

            pincode: {
                type: String,
                match: /^[1-9]\d{5}$/
            }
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

        paymentStatus: {
            type: String,
            enum: [
                "pending",
                "processing",
                "paid",
                "failed",
                "partially_refunded",
                "refunded"
            ],
            default: "pending"
        },

        orderStatus: {
            type: String,
            enum: [
                "pending",
                "confirmed",
                "processing",
                "ready_for_pickup",
                "shipped",
                "in_transit",
                "delivered",
                "completed",
                "cancelled",
                "disputed"
            ],
            default: "pending"
        },

        buyerNotes: {
            type: String,
            trim: true,
            maxlength: 1000
        },

        sellerNotes: {
            type: String,
            trim: true,
            maxlength: 1000
        },

        cancellationReason: {
            type: String,
            trim: true,
            maxlength: 500
        },

        cancelledBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        confirmedAt: {
            type: Date,
            default: null
        },

        shippedAt: {
            type: Date,
            default: null
        },

        deliveredAt: {
            type: Date,
            default: null
        },

        completedAt: {
            type: Date,
            default: null
        },

        cancelledAt: {
            type: Date,
            default: null
        },

        estimatedDeliveryDate: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Validate order and calculate total amount

orderSchema.pre("validate", function () {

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

    if (this.orderType === "negotiated" && !this.offer) {
        this.invalidate(
            "offer",
            "Offer reference is required"
        );
    }

    if (this.deliveryMethod !== "self_pickup") {

        const requiredFields = [
            "recipientName",
            "phone",
            "addressLine",
            "district",
            "state",
            "pincode"
        ];

        for (const field of requiredFields) {
            if (!this.deliveryAddress?.[field]) {
                this.invalidate(
                    `deliveryAddress.${field}`,
                    `${field} is required for delivery`
                );
            }
        }
    }

    // All monetary amounts are stored in paise

    const grossAmount =
        this.subtotal +
        this.deliveryCharge +
        this.platformFee +
        this.taxAmount;

    if (this.discountAmount > grossAmount) {
        this.invalidate(
            "discountAmount",
            "Discount cannot exceed gross amount"
        );
    }

    this.totalAmount =
        grossAmount - this.discountAmount;
});


// Database indexes

orderSchema.index({
    buyer: 1,
    orderStatus: 1,
    createdAt: -1
});

orderSchema.index({
    seller: 1,
    orderStatus: 1,
    createdAt: -1
});

orderSchema.index({
    paymentStatus: 1,
    orderStatus: 1
});

orderSchema.index({
    orderStatus: 1,
    createdAt: -1
});


// Prevent multiple orders from the same offer

orderSchema.index(
    { offer: 1 },
    {
        unique: true,
        partialFilterExpression: {
            offer: { $type: "objectId" }
        }
    }
);


// Export Order Model

module.exports = mongoose.model(
    "Order",
    orderSchema
);