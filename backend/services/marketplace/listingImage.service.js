const mongoose = require("mongoose");

const ListingImage = require("../../models/marketplace/listingImage.model");
const Listing = require("../../models/marketplace/listing.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

const MAX_IMAGES = 5;

/* ==========================================
   Validate Object ID
========================================== */

const validateId = (id) => {

    if (!mongoose.isObjectIdOrHexString(id)) {
        throw new ApiError(400, "Invalid ID");
    }
};

/* ==========================================
   Verify Listing Ownership
========================================== */

const verifyOwnership = async (
    userId,
    listingId,
    session = null
) => {

    validateId(userId);
    validateId(listingId);

    const user = await User.findOne({
        _id: userId,
        role: { $in: ["farmer", "fpo"] },
        isActive: true,
        isBlocked: false,
        deletedAt: null
    }).session(session);

    if (!user) {
        throw new ApiError(403, "Seller access required");
    }

    const listing = await Listing.findOne({
        _id: listingId,
        seller: userId,
        deletedAt: null
    }).session(session);

    if (!listing) {
        throw new ApiError(404, "Listing not found");
    }

    if (!["draft", "rejected"].includes(listing.status)) {

        throw new ApiError(
            409,
            "Images can only be changed on draft or rejected listings"
        );
    }

    return listing;
};

/* ==========================================
   Image Transaction
========================================== */

const withImageTransaction = async (
    userId,
    listingId,
    operation
) => {

    const session = await mongoose.startSession();

    try {

        let result;

        await session.withTransaction(async () => {

            await verifyOwnership(
                userId,
                listingId,
                session
            );

            // Serialize image changes for this listing.
            const lock = await Listing.updateOne(
                {
                    _id: listingId,
                    seller: userId,
                    deletedAt: null,
                    status: { $in: ["draft", "rejected"] }
                },
                {
                    $currentDate: { updatedAt: true }
                },
                {
                    session,
                    timestamps: false
                }
            );

            if (!lock.matchedCount) {
                throw new ApiError(409, "Listing changed");
            }

            result = await operation(session);
        });

        return result;

    } finally {

        await session.endSession();
    }
};

/* ==========================================
   Validate Trusted Upload Metadata
========================================== */

const validateImageData = (data) => {

    if (!data || typeof data !== "object") {
        throw new ApiError(400, "Image data is required");
    }

    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp"
    ];

    if (!allowedTypes.includes(data.mimeType)) {
        throw new ApiError(400, "Unsupported image format");
    }

    if (
        !Number.isSafeInteger(data.fileSize) ||
        data.fileSize < 1 ||
        data.fileSize > 5 * 1024 * 1024
    ) {
        throw new ApiError(400, "Image size must be within 5 MB");
    }

    let url;

    try {
        url = new URL(data.imageUrl);
    } catch {
        throw new ApiError(400, "Invalid image URL");
    }

    if (
        url.protocol !== "https:" ||
        url.hostname !== "res.cloudinary.com"
    ) {
        throw new ApiError(400, "Invalid Cloudinary image URL");
    }

    if (
        typeof data.publicId !== "string" ||
        !data.publicId.trim()
    ) {
        throw new ApiError(400, "Image public ID is required");
    }
};

/* ==========================================
   Add Listing Image

   data must come from the trusted storage service.
   Never pass raw req.body into this function.
========================================== */

const addListingImage = async (
    userId,
    listingId,
    data
) => {

    validateImageData(data);

    try {

        return await withImageTransaction(
            userId,
            listingId,
            async (session) => {

                const count = await ListingImage.countDocuments({
                    listing: listingId,
                    isActive: true
                }).session(session);

                if (count >= MAX_IMAGES) {

                    throw new ApiError(
                        400,
                        "Maximum 5 images allowed per listing"
                    );
                }

                const lastImage = await ListingImage.findOne({
                    listing: listingId,
                    isActive: true
                })
                    .sort({ displayOrder: -1 })
                    .session(session);

                const [image] = await ListingImage.create(
                    [{
                        listing: listingId,
                        uploadedBy: userId,
                        imageUrl: data.imageUrl,
                        publicId: data.publicId,
                        thumbnailUrl: data.thumbnailUrl,
                        altText: data.altText,
                        mimeType: data.mimeType,
                        fileSize: data.fileSize,
                        width: data.width,
                        height: data.height,
                        isPrimary: count === 0,
                        displayOrder: lastImage
                            ? lastImage.displayOrder + 1
                            : 0,
                        isActive: true
                    }],
                    { session }
                );

                return image;
            }
        );

    } catch (error) {

        if (error.code === 11000) {
            throw new ApiError(409, "Image already exists");
        }

        throw error;
    }
};

/* ==========================================
   Get Public Listing Images
========================================== */

const getListingImages = async (listingId) => {

    validateId(listingId);

    const ListingService = require("./listing.service");

    await ListingService.getListingById(listingId);

    return ListingImage.find({
        listing: listingId,
        isActive: true
    })
        .select(
            "imageUrl thumbnailUrl altText " +
            "width height isPrimary displayOrder"
        )
        .sort({
            isPrimary: -1,
            displayOrder: 1,
            _id: 1
        })
        .lean();
};

/* ==========================================
   Get Seller Listing Images
========================================== */

const getMyListingImages = async (
    userId,
    listingId
) => {

    validateId(userId);
    validateId(listingId);

    const listing = await Listing.exists({
        _id: listingId,
        seller: userId,
        deletedAt: null
    });

    if (!listing) {
        throw new ApiError(404, "Listing not found");
    }

    return ListingImage.find({
        listing: listingId,
        isActive: true
    })
        .select("-publicId")
        .sort({
            isPrimary: -1,
            displayOrder: 1,
            _id: 1
        })
        .lean();
};

/* ==========================================
   Set Primary Image
========================================== */

const setPrimaryImage = async (
    userId,
    listingId,
    imageId
) => {

    validateId(imageId);

    return withImageTransaction(
        userId,
        listingId,
        async (session) => {

            const image = await ListingImage.findOne({
                _id: imageId,
                listing: listingId,
                isActive: true
            }).session(session);

            if (!image) {
                throw new ApiError(404, "Image not found");
            }

            await ListingImage.updateMany(
                {
                    listing: listingId,
                    isActive: true,
                    isPrimary: true
                },
                {
                    $set: { isPrimary: false }
                },
                { session }
            );

            return ListingImage.findOneAndUpdate(
                {
                    _id: imageId,
                    listing: listingId,
                    isActive: true
                },
                {
                    $set: { isPrimary: true }
                },
                {
                    new: true,
                    runValidators: true,
                    session
                }
            );
        }
    );
};

/* ==========================================
   Update Image Details
========================================== */

const updateListingImage = async (
    userId,
    listingId,
    imageId,
    data
) => {

    validateId(imageId);

    const updates = {};

    if (data.altText !== undefined) {
        updates.altText = data.altText;
    }

    if (data.displayOrder !== undefined) {

        if (
            !Number.isSafeInteger(data.displayOrder) ||
            data.displayOrder < 0
        ) {
            throw new ApiError(400, "Invalid display order");
        }

        updates.displayOrder = data.displayOrder;
    }

    if (!Object.keys(updates).length) {
        throw new ApiError(400, "No valid fields to update");
    }

    return withImageTransaction(
        userId,
        listingId,
        async (session) => {

            const image = await ListingImage.findOneAndUpdate(
                {
                    _id: imageId,
                    listing: listingId,
                    isActive: true
                },
                { $set: updates },
                {
                    new: true,
                    runValidators: true,
                    session
                }
            );

            if (!image) {
                throw new ApiError(404, "Image not found");
            }

            return image;
        }
    );
};

/* ==========================================
   Soft Delete Listing Image
========================================== */

const deleteListingImage = async (
    userId,
    listingId,
    imageId
) => {

    validateId(imageId);

    return withImageTransaction(
        userId,
        listingId,
        async (session) => {

            const image = await ListingImage.findOne({
                _id: imageId,
                listing: listingId,
                isActive: true
            }).session(session);

            if (!image) {
                throw new ApiError(404, "Image not found");
            }

            const wasPrimary = image.isPrimary;

            image.isActive = false;
            image.isPrimary = false;

            await image.save({ session });

            if (wasPrimary) {

                const nextImage = await ListingImage.findOne({
                    listing: listingId,
                    isActive: true
                })
                    .sort({
                        displayOrder: 1,
                        _id: 1
                    })
                    .session(session);

                if (nextImage) {

                    nextImage.isPrimary = true;

                    await nextImage.save({ session });
                }
            }

            return {
                message: "Image removed successfully"
            };
        }
    );
};

/* ==========================================
   Get Image Count
========================================== */

const getImageCount = async (userId, listingId) => {

    validateId(userId);
    validateId(listingId);

    const listing = await Listing.exists({
        _id: listingId,
        seller: userId,
        deletedAt: null
    });

    if (!listing) {
        throw new ApiError(404, "Listing not found");
    }

    const totalImages = await ListingImage.countDocuments({
        listing: listingId,
        isActive: true
    });

    return {
        totalImages,
        maximumImages: MAX_IMAGES,
        remainingImages: Math.max(
            0,
            MAX_IMAGES - totalImages
        )
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    addListingImage,
    getListingImages,
    getMyListingImages,
    setPrimaryImage,
    updateListingImage,
    deleteListingImage,
    getImageCount
};
