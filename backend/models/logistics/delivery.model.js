const mongoose = require("mongoose");
const { randomUUID } = require("crypto");

const deliverySchema = new mongoose.Schema(
    {
        deliveryNumber: {
            type: String,
            required: true,
            unique: true,
            immutable: true,
            default: () => `DEL-${randomUUID().toUpperCase()}`
        },

        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            required: true,
            unique: true,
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

        deliveryMethod: {
            type: String,
            enum: [
                "self_pickup",
                "seller_delivery",
                "third_party_delivery"
            ],
            required: true
        },

        logisticsProvider: {
            name: {
                type: String,
                trim: true
            },

            trackingNumber: {
                type: String,
                trim: true
            },

            trackingUrl: {
                type: String,
                trim: true,
                match: /^https:\/\//i
            },

            contactNumber: {
                type: String,
                trim: true,
                match: /^[6-9]\d{9}$/
            }
        },

        driverDetails: {
            name: {
                type: String,
                trim: true
            },

            phone: {
                type: String,
                match: /^[6-9]\d{9}$/
            },

            vehicleNumber: {
                type: String,
                uppercase: true,
                trim: true
            },

            vehicleType: {
                type: String,
                enum: [
                    "bike",
                    "auto",
                    "pickup",
                    "tractor",
                    "mini_truck",
                    "truck",
                    "other"
                ]
            }
        },

        pickupAddress: {
            addressLine: {
                type: String,
                required: true,
                trim: true
            },

            district: {
                type: String,
                required: true,
                trim: true
            },

            state: {
                type: String,
                required: true,
                trim: true
            },

            pincode: {
                type: String,
                match: /^[1-9]\d{5}$/
            }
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

        shipmentWeight: {
            type: Number,
            min: 0.001
        },

        weightUnit: {
            type: String,
            enum: ["kg", "quintal", "tonne"],
            default: "kg"
        },

        deliveryCharge: {
            type: Number,
            min: 0,
            default: 0,
            validate: Number.isSafeInteger
        },

        currency: {
            type: String,
            enum: ["INR"],
            default: "INR"
        },

        status: {
            type: String,
            enum: [
                "pending",
                "assigned",
                "ready_for_pickup",
                "picked_up",
                "in_transit",
                "out_for_delivery",
                "delivered",
                "failed",
                "cancelled",
                "returned"
            ],
            default: "pending"
        },

        trackingHistory: [{
            status: {
                type: String,
                enum: [
                    "pending",
                    "assigned",
                    "ready_for_pickup",
                    "picked_up",
                    "in_transit",
                    "out_for_delivery",
                    "delivered",
                    "failed",
                    "cancelled",
                    "returned"
                ],
                required: true
            },

            location: {
                type: String,
                trim: true
            },

            remarks: {
                type: String,
                trim: true,
                maxlength: 500
            },

            updatedBy: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User"
            },

            timestamp: {
                type: Date,
                default: Date.now
            }
        }],

        proofOfDelivery: {
            imageUrl: {
                type: String,
                trim: true,
                match: /^https:\/\//i
            },

            receivedBy: {
                type: String,
                trim: true
            },

            isVerified: {
                type: Boolean,
                default: false
            },

            verifiedAt: {
                type: Date,
                default: null
            }
        },

        estimatedPickupDate: {
            type: Date,
            default: null
        },

        estimatedDeliveryDate: {
            type: Date,
            default: null
        },

        pickedUpAt: {
            type: Date,
            default: null
        },

        deliveredAt: {
            type: Date,
            default: null
        },

        failureReason: {
            type: String,
            trim: true,
            maxlength: 500
        },

        cancellationReason: {
            type: String,
            trim: true,
            maxlength: 500
        },

        deliveryInstructions: {
            type: String,
            trim: true,
            maxlength: 1000
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Validate delivery details

deliverySchema.pre("validate", function () {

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
                    `${field} is required`
                );
            }
        }
    }

    if (
        this.estimatedPickupDate &&
        this.estimatedDeliveryDate &&
        this.estimatedDeliveryDate < this.estimatedPickupDate
    ) {
        this.invalidate(
            "estimatedDeliveryDate",
            "Delivery date cannot be before pickup date"
        );
    }

    if (
        this.pickedUpAt &&
        this.deliveredAt &&
        this.deliveredAt < this.pickedUpAt
    ) {
        this.invalidate(
            "deliveredAt",
            "Delivery time cannot be before pickup time"
        );
    }

    if (this.status === "delivered" && !this.deliveredAt) {
        this.invalidate(
            "deliveredAt",
            "Delivery completion time is required"
        );
    }
});


// Database indexes

deliverySchema.index({
    buyer: 1,
    status: 1
});

deliverySchema.index({
    seller: 1,
    status: 1
});

deliverySchema.index({
    status: 1,
    estimatedDeliveryDate: 1
});

deliverySchema.index({
    "logisticsProvider.trackingNumber": 1
});

deliverySchema.index({
    status: 1,
    createdAt: -1
});


// Export Delivery Model

module.exports = mongoose.model(
    "Delivery",
    deliverySchema
);