const mongoose = require("mongoose");

const listingImageSchema = new mongoose.Schema(
    {
        listing: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Listing",
            required: true
        },

        uploadedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        imageUrl: {
            type: String,
            required: [true, "Image URL is required"],
            trim: true,
            match: /^https:\/\//i
        },

        publicId: {
            type: String,
            trim: true,
            unique: true,
            sparse: true
        },

        thumbnailUrl: {
            type: String,
            trim: true,
            match: /^https:\/\//i
        },

        altText: {
            type: String,
            trim: true,
            maxlength: 200
        },

        mimeType: {
            type: String,
            enum: [
                "image/jpeg",
                "image/png",
                "image/webp"
            ],
            required: true
        },

        fileSize: {
            type: Number,
            required: true,
            min: 1,
            max: 5 * 1024 * 1024
        },

        width: {
            type: Number,
            min: 1
        },

        height: {
            type: Number,
            min: 1
        },

        isPrimary: {
            type: Boolean,
            default: false
        },

        displayOrder: {
            type: Number,
            min: 0,
            default: 0
        },

        isActive: {
            type: Boolean,
            default: true
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Database indexes

listingImageSchema.index({
    listing: 1,
    isActive: 1,
    displayOrder: 1
});


// Allow only one active primary image per listing

listingImageSchema.index(
    { listing: 1 },
    {
        unique: true,
        partialFilterExpression: {
            isPrimary: true,
            isActive: true
        }
    }
);

listingImageSchema.index({ uploadedBy: 1 });


// Export Listing Image Model

module.exports = mongoose.model(
    "ListingImage",
    listingImageSchema
);
