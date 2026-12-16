const mongoose = require("mongoose");

const fpoSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true
        },

        fpoId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true
        },

        organizationName: {
            type: String,
            required: true,
            trim: true,
            minlength: 3,
            maxlength: 150
        },

        registrationNumber: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            uppercase: true
        },

        registrationDate: {
            type: Date
        },

        organizationType: {
            type: String,
            enum: [
                "producer_company",
                "cooperative_society",
                "other"
            ],
            required: true
        },

        description: {
            type: String,
            trim: true,
            maxlength: 2000
        },

        gstNumber: {
            type: String,
            trim: true,
            uppercase: true,
            match: [
                /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,
                "Invalid GST number format"
            ]
        },

        contactPerson: {
            name: {
                type: String,
                required: true,
                trim: true
            },

            designation: {
                type: String,
                trim: true
            },

            phone: {
                type: String,
                match: /^[6-9]\d{9}$/
            },

            email: {
                type: String,
                lowercase: true,
                trim: true,
                match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
            }
        },

        address: {
            village: {
                type: String,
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

        members: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: "Farmer"
        }],

        majorCrops: [{
            type: String,
            trim: true
        }],

        storageCapacity: {
            quantity: {
                type: Number,
                min: 0,
                default: 0
            },

            unit: {
                type: String,
                enum: ["kg", "quintal", "tonne"],
                default: "tonne"
            }
        },

        logo: {
            type: String,
            default: null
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


// Virtual field for total members

fpoSchema.virtual("totalMembers").get(function () {
    return this.members.length;
});

fpoSchema.set("toJSON", { virtuals: true });
fpoSchema.set("toObject", { virtuals: true });


// Database indexes

fpoSchema.index({
    "address.state": 1,
    "address.district": 1
});

fpoSchema.index({ members: 1 });

fpoSchema.index({ majorCrops: 1 });

fpoSchema.index({ verificationStatus: 1 });

fpoSchema.index({ trustScore: -1 });


// Export FPO Model

module.exports = mongoose.model("FPO", fpoSchema);