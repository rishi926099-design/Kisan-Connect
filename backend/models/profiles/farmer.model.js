const mongoose = require("mongoose");

const farmerSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true
        },

        farmerId: {
            type: String,
            trim: true,
            unique: true,
            sparse: true
        },

        address: {
            village: {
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

        landDetails: {
            totalLand: {
                type: Number,
                min: 0
            },
            unit: {
                type: String,
                enum: ["acre", "hectare", "bigha"],
                default: "acre"
            },
            ownershipType: {
                type: String,
                enum: ["owned", "leased", "both"]
            }
        },

        farmingType: {
            type: String,
            enum: [
                "organic",
                "conventional",
                "mixed"
            ],
            default: "conventional"
        },

        crops: [{
            type: String,
            trim: true
        }],

        farmingExperience: {
            type: Number,
            min: 0,
            default: 0
        },

        preferredLanguage: {
            type: String,
            default: "Hindi",
            trim: true
        },

        verificationStatus: {
            type: String,
            enum: [
                "pending",
                "verified",
                "rejected"
            ],
            default: "pending"
        },

        verifiedAt: {
            type: Date,
            default: null
        },

        trustScore: {
            type: Number,
            min: 0,
            max: 100,
            default: 0
        },

        averageRating: {
            type: Number,
            min: 0,
            max: 5,
            default: 0
        },

        totalReviews: {
            type: Number,
            min: 0,
            default: 0
        },

        totalOrders: {
            type: Number,
            min: 0,
            default: 0
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Database indexes

farmerSchema.index({
    "address.state": 1,
    "address.district": 1
});

farmerSchema.index({ crops: 1 });

farmerSchema.index({ verificationStatus: 1 });

farmerSchema.index({ trustScore: -1 });


// Export Farmer Model

module.exports = mongoose.model(
    "Farmer",
    farmerSchema
);