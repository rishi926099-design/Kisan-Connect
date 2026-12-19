const mongoose = require("mongoose");

const Offer = require("../../models/marketplace/offer.model");
const Listing = require("../../models/marketplace/listing.model");
const User = require("../../models/auth/user.model");
const Buyer = require("../../models/profiles/buyer.model");
const ListingService = require("./listing.service");

const ApiError = require("../../utils/ApiError");

const {
    generateOfferId
} = require("../../utils/generateUniqueId");

const {
    getPagination,
    getPaginationMeta
} = require("../../utils/pagination");

const {
    rupeesToPaise
} = require("../../utils/calculateAmount");

const OFFER_EXPIRY_HOURS = 48;

/* ==========================================
   Validate Object ID
========================================== */

const validateId = (id) => {

    if (!mongoose.isObjectIdOrHexString(id)) {
        throw new ApiError(400, "Invalid ID");
    }
};

/* ==========================================
   Verify Active Account
========================================== */

const verifyAccount = async (userId, roles) => {

    validateId(userId);

    const user = await User.findOne({
        _id: userId,
        role: { $in: roles },
        isActive: true,
        isBlocked: false,
        deletedAt: null
    });

    if (!user) {
        throw new ApiError(403, "Access denied");
    }

    return user;
};

/* ==========================================
   Verify Buyer
========================================== */

const verifyBuyer = async (userId) => {

    const user = await verifyAccount(
        userId,
        ["buyer"]
    );

    const profile = await Buyer.exists({
        user: userId,
        verificationStatus: "verified"
    });

    if (!profile) {

        throw new ApiError(
            403,
            "Verified buyer profile required"
        );
    }

    return user;
};

/* ==========================================
   Validate Price
========================================== */

const validatePrice = (value) => {

    if (
        !["string", "number"].includes(typeof value) ||
        !/^\d+(\.\d{1,2})?$/.test(String(value))
    ) {
        throw new ApiError(400, "Invalid offer price");
    }

    const price = Number(value);

    if (!Number.isFinite(price) || price <= 0) {
        throw new ApiError(400, "Invalid offer price");
    }

    try {

        rupeesToPaise(value);

    } catch {

        throw new ApiError(400, "Invalid offer price");
    }

    return price;
};

/* ==========================================
   Validate Quantity
========================================== */

const validateQuantity = (value) => {

    if (
        !["string", "number"].includes(typeof value) ||
        !/^\d+(\.\d{1,3})?$/.test(String(value))
    ) {
        throw new ApiError(400, "Invalid quantity");
    }

    const quantity = Number(value);

    if (
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        !Number.isSafeInteger(
            Math.round(quantity * 1000)
        )
    ) {
        throw new ApiError(400, "Invalid quantity");
    }

    return quantity;
};

/* ==========================================
   Verify Listing Availability
========================================== */

const verifyListing = async (listingId, quantity) => {

    validateId(listingId);

    const listing = await ListingService.getListingById(
        listingId
    );

    if (!listing.isNegotiable) {

        throw new ApiError(
            400,
            "Price negotiation is not available"
        );
    }

    if (quantity < listing.minimumOrderQuantity) {

        throw new ApiError(
            400,
            "Quantity is below minimum order quantity"
        );
    }

    if (quantity > listing.availableQuantity) {

        throw new ApiError(
            409,
            "Insufficient available quantity"
        );
    }

    return listing;
};

/* ==========================================
   Create Offer
========================================== */

const createOffer = async (buyerId, data) => {

    await verifyBuyer(buyerId);

    const quantity = validateQuantity(
        data.quantity
    );

    const offeredPrice = validatePrice(
        data.offeredPricePerUnit
    );

    const listing = await verifyListing(
        data.listing,
        quantity
    );

    if (
        String(listing.seller._id) === String(buyerId)
    ) {
        throw new ApiError(
            400,
            "You cannot negotiate your own listing"
        );
    }

    const session = await mongoose.startSession();

    try {

        let offer;

        await session.withTransaction(async () => {

            const currentListing =
                await Listing.findOneAndUpdate(
                    {
                        _id: listing._id,
                        seller: listing.seller._id,
                        status: "active",
                        deletedAt: null,
                        isNegotiable: true,
                        availableQuantity: {
                            $gte: quantity
                        },
                        minimumOrderQuantity: {
                            $lte: quantity
                        },
                        $or: [
                            { expiryDate: null },
                            {
                                expiryDate: {
                                    $gt: new Date()
                                }
                            }
                        ]
                    },
                    {
                        $currentDate: {
                            updatedAt: true
                        }
                    },
                    {
                        new: true,
                        session,
                        timestamps: false
                    }
                );

            if (!currentListing) {
                throw new ApiError(
                    409,
                    "Listing is no longer available"
                );
            }

            const existingOffer = await Offer.exists({
                listing: listing._id,
                buyer: buyerId,
                status: {
                    $in: [
                        "pending",
                        "countered",
                        "accepted"
                    ]
                },
                expiresAt: { $gt: new Date() }
            }).session(session);

            if (existingOffer) {

                throw new ApiError(
                    409,
                    "An active offer already exists"
                );
            }

            [offer] = await Offer.create(
                [{
                    offerId: generateOfferId(),

                    listing: currentListing._id,

                    buyer: buyerId,

                    seller: currentListing.seller,

                    quantity,

                    unit: currentListing.unit,

                    originalPricePerUnit:
                        currentListing.pricePerUnit,

                    offeredPricePerUnit: offeredPrice,

                    currency: "INR",

                    message: data.message,

                    status: "pending",

                    expiresAt: new Date(
                        Date.now() +
                        OFFER_EXPIRY_HOURS *
                        60 * 60 * 1000
                    )
                }],
                { session }
            );
        });

        return offer;

    } finally {

        await session.endSession();
    }
};

/* ==========================================
   Get Offer By ID
========================================== */

const getOfferById = async (userId, offerId) => {

    await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    validateId(offerId);

    const offer = await Offer.findOne({
        _id: offerId,
        $or: [
            { buyer: userId },
            { seller: userId }
        ]
    })
        .populate(
            "listing",
            "title cropName unit pricePerUnit status"
        )
        .populate(
            "buyer",
            "fullName profileImage"
        )
        .populate(
            "seller",
            "fullName profileImage"
        );

    if (!offer) {
        throw new ApiError(404, "Offer not found");
    }

    return offer;
};

/* ==========================================
   Get My Offers
========================================== */

const getMyOffers = async (userId, query = {}) => {

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    const { page, limit, skip } = getPagination(query);

    const filter = user.role === "buyer"
        ? { buyer: userId }
        : { seller: userId };

    const allowedStatuses = [
        "pending",
        "countered",
        "accepted",
        "rejected",
        "cancelled",
        "expired",
        "converted"
    ];

    if (query.status !== undefined) {

        if (!allowedStatuses.includes(query.status)) {
            throw new ApiError(400, "Invalid offer status");
        }

        filter.status = query.status;
    }

    const [offers, total] = await Promise.all([

        Offer.find(filter)
            .populate(
                "listing",
                "title cropName unit pricePerUnit status"
            )
            .populate(
                "buyer",
                "fullName profileImage"
            )
            .populate(
                "seller",
                "fullName profileImage"
            )
            .sort({
                createdAt: -1,
                _id: -1
            })
            .skip(skip)
            .limit(limit)
            .lean(),

        Offer.countDocuments(filter)
    ]);

    return {

        offers,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Seller Counter Offer
========================================== */

const counterOffer = async (
    sellerId,
    offerId,
    data
) => {

    await verifyAccount(
        sellerId,
        ["farmer", "fpo"]
    );

    validateId(offerId);

    const counterPrice = validatePrice(
        data.counterPricePerUnit
    );

    const offer = await Offer.findOne({
        _id: offerId,
        seller: sellerId,
        status: "pending",
        expiresAt: { $gt: new Date() }
    });

    if (!offer) {

        throw new ApiError(
            404,
            "Eligible offer not found"
        );
    }

    await verifyListing(
        offer.listing,
        offer.quantity
    );

    offer.counterPricePerUnit = counterPrice;
    offer.sellerResponse = data.sellerResponse;
    offer.status = "countered";
    offer.respondedAt = new Date();

    await offer.validate();

    const updated = await Offer.findOneAndUpdate(
        {
            _id: offerId,
            seller: sellerId,
            status: "pending",
            expiresAt: { $gt: new Date() }
        },
        {
            $set: {
                counterPricePerUnit: counterPrice,
                sellerResponse: offer.sellerResponse,
                status: "countered",
                respondedAt: offer.respondedAt
            }
        },
        {
            new: true,
            runValidators: true
        }
    );

    if (!updated) {
        throw new ApiError(409, "Offer has changed");
    }

    return updated;
};

/* ==========================================
   Accept Offer
========================================== */

const acceptOffer = async (userId, offerId) => {

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    validateId(offerId);

    const filter = {
        _id: offerId,
        expiresAt: { $gt: new Date() }
    };

    if (user.role === "buyer") {

        await verifyBuyer(userId);

        filter.buyer = userId;
        filter.status = "countered";

    } else {

        filter.seller = userId;
        filter.status = "pending";
    }

    const offer = await Offer.findOne(filter);

    if (!offer) {

        throw new ApiError(
            404,
            "Eligible offer not found"
        );
    }

    await verifyBuyer(offer.buyer);

    const listing = await verifyListing(
        offer.listing,
        offer.quantity
    );

    if (
        String(listing.seller._id) !==
        String(offer.seller)
    ) {
        throw new ApiError(409, "Listing seller changed");
    }

    if (listing.unit !== offer.unit) {
        throw new ApiError(409, "Listing unit changed");
    }

    const finalPrice = validatePrice(
        offer.status === "countered"
            ? offer.counterPricePerUnit
            : offer.offeredPricePerUnit
    );

    offer.status = "accepted";
    offer.finalPricePerUnit = finalPrice;
    offer.acceptedAt = new Date();

    await offer.validate();

    const updated = await Offer.findOneAndUpdate(
        {
            ...filter,
            expiresAt: { $gt: new Date() }
        },
        {
            $set: {
                status: "accepted",
                finalPricePerUnit: finalPrice,
                acceptedAt: offer.acceptedAt,
                respondedAt: new Date()
            }
        },
        {
            new: true,
            runValidators: true
        }
    );

    if (!updated) {
        throw new ApiError(409, "Offer has changed");
    }

    return updated;
};

/* ==========================================
   Reject Offer
========================================== */

const rejectOffer = async (
    userId,
    offerId,
    data = {}
) => {

    const user = await verifyAccount(
        userId,
        ["buyer", "farmer", "fpo"]
    );

    validateId(offerId);

    const filter = {
        _id: offerId,
        expiresAt: { $gt: new Date() }
    };

    if (user.role === "buyer") {

        filter.buyer = userId;
        filter.status = "countered";

    } else {

        filter.seller = userId;
        filter.status = "pending";
    }

    const offer = await Offer.findOneAndUpdate(
        filter,
        {
            $set: {
                status: "rejected",
                rejectionReason: data.rejectionReason,
                respondedAt: new Date()
            }
        },
        {
            new: true,
            runValidators: true
        }
    );

    if (!offer) {

        throw new ApiError(
            404,
            "Eligible offer not found"
        );
    }

    return offer;
};

/* ==========================================
   Cancel Offer
========================================== */

const cancelOffer = async (buyerId, offerId) => {

    await verifyAccount(buyerId, ["buyer"]);

    validateId(offerId);

    const offer = await Offer.findOneAndUpdate(
        {
            _id: offerId,
            buyer: buyerId,
            status: {
                $in: [
                    "pending",
                    "countered",
                    "accepted"
                ]
            },
            expiresAt: { $gt: new Date() },
            order: null
        },
        {
            $set: {
                status: "cancelled",
                respondedAt: new Date()
            }
        },
        {
            new: true,
            runValidators: true
        }
    );

    if (!offer) {

        throw new ApiError(
            409,
            "Offer cannot be cancelled"
        );
    }

    return offer;
};

/* ==========================================
   Expire Old Offers
========================================== */

const expireOffers = async () => {

    const result = await Offer.updateMany(
        {
            status: {
                $in: [
                    "pending",
                    "countered",
                    "accepted"
                ]
            },
            expiresAt: { $lte: new Date() },
            order: null
        },
        {
            $set: {
                status: "expired"
            }
        }
    );

    return {
        expiredOffers: result.modifiedCount
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    createOffer,
    getOfferById,
    getMyOffers,
    counterOffer,
    acceptOffer,
    rejectOffer,
    cancelOffer,
    expireOffers
};
