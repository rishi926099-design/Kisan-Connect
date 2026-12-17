const mongoose = require("mongoose");

const categorySchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Category name is required"],
            trim: true,
            minlength: 2,
            maxlength: 100
        },

        slug: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
            match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/
        },

        description: {
            type: String,
            trim: true,
            maxlength: 1000
        },

        parentCategory: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Category",
            default: null
        },

        image: {
            type: String,
            default: null
        },

        icon: {
            type: String,
            default: null
        },

        isActive: {
            type: Boolean,
            default: true
        },

        isFeatured: {
            type: Boolean,
            default: false
        },

        displayOrder: {
            type: Number,
            min: 0,
            default: 0
        },

        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);


// Generate slug automatically

categorySchema.pre("validate", function () {
    if (!this.slug && this.name) {
        this.slug = this.name
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
    }
});


// Prevent self-reference

categorySchema.path("parentCategory").validate(
    function (value) {
        return !value || !value.equals(this._id);
    },
    "Category cannot be its own parent"
);


// Database indexes

categorySchema.index({
    parentCategory: 1,
    isActive: 1,
    displayOrder: 1
});

categorySchema.index({
    isFeatured: 1,
    isActive: 1
});


// Export Category Model

module.exports = mongoose.model(
    "Category",
    categorySchema
);