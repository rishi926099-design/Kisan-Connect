const mongoose = require("mongoose");

const Listing = require("../../models/marketplace/listing.model");
const Category = require("../../models/marketplace/category.model");
const User = require("../../models/auth/user.model");
const Farmer = require("../../models/profiles/farmer.model");
const FPO = require("../../models/profiles/fpo.model");

const ApiError = require("../../utils/ApiError");

const {
    generateListingId
} = require("../../utils/generateUniqueId");

const {
    getPagination,
    getPaginationMeta
} = require("../../utils/pagination");

/* ==========================================
   Validate Object ID
========================================== */

const validateId = (id) => {

    if (!mongoose.isObjectIdOrHexString(id)) {
        throw new ApiError(400, "Invalid ID");
    }
};

/* ==========================================
   Verify Seller
========================================== */

const verifySeller = async (userId) => {

    validateId(userId);

    const user = await User.findOne({
        _id: userId,
        role: { $in: ["farmer", "fpo"] },
        isActive: true,
        isBlocked: false,
        deletedAt: null
    });

    if (!user) {
        throw new ApiError(403, "Seller access required");
    }

    const Profile = user.role === "farmer"
        ? Farmer
        : FPO;

    const profile = await Profile.findOne({
        user: userId,
        verificationStatus: "verified"
    });

    if (!profile) {
        throw new ApiError(
            403,
            "Verified seller profile required"
        );
    }

    return user;
};

/* ==========================================
   Verify Category
========================================== */

const verifyCategory = async (categoryId) => {

    validateId(categoryId);

    const category = await Category.exists({
        _id: categoryId,
        isActive: true
    });

    if (!category) {
        throw new ApiError(
            404,
            "Active category not found"
        );
    }
};

/* ==========================================
   Allowed Listing Fields
========================================== */

const getListingFields = (data) => {

    const fields = {};

    const allowed = [
        "category",
        "title",
        "description",
        "cropName",
        "variety",
        "quantity",
        "minimumOrderQuantity",
        "unit",
        "pricePerUnit",
        "isNegotiable",
        "qualityGrade",
        "farmingType",
        "harvestDate",
        "expiryDate",
        "deliveryOptions",
        "tags"
    ];

    for (const field of allowed) {

        if (data[field] !== undefined) {
            fields[field] = data[field];
        }
    }

    if (data.location) {

        fields.location = {};

        for (const field of [
            "village",
            "district",
            "state",
            "pincode"
        ]) {

            if (data.location[field] !== undefined) {
                fields.location[field] =
                    data.location[field];
            }
        }
    }

    return fields;
};

/* ==========================================
   Create Listing
========================================== */

const createListing = async (userId, data) => {

    const seller = await verifySeller(userId);

    const fields = getListingFields(data);

    await verifyCategory(fields.category);

    return Listing.create({

        ...fields,

        listingId: generateListingId(),

        seller: seller._id,

        sellerType: seller.role,

        availableQuantity: fields.quantity,

        currency: "INR",

        status: "draft",

        isFeatured: false,

        isOrganicCertified: false,

        aiGenerated: false
    });
};

/* ==========================================
   Public Listing Filter
========================================== */

const publicFilter = () => ({

    status: "active",

    deletedAt: null,

    availableQuantity: { $gt: 0 },

    $or: [
        { expiryDate: null },
        { expiryDate: { $gt: new Date() } }
    ]
});

/* ==========================================
   Public Listing Aggregation
========================================== */

const publicPipeline = (filter) => [

    { $match: filter },

    {
        $lookup: {
            from: User.collection.name,
            localField: "seller",
            foreignField: "_id",
            as: "account"
        }
    },

    { $unwind: "$account" },

    {
        $match: {
            "account.isActive": true,
            "account.isBlocked": false,
            "account.deletedAt": null,
            $expr: {
                $eq: ["$sellerType", "$account.role"]
            }
        }
    },

    {
        $lookup: {
            from: Farmer.collection.name,
            localField: "seller",
            foreignField: "user",
            as: "farmerProfile"
        }
    },

    {
        $lookup: {
            from: FPO.collection.name,
            localField: "seller",
            foreignField: "user",
            as: "fpoProfile"
        }
    },

    {
        $match: {
            $or: [
                {
                    sellerType: "farmer",
                    "farmerProfile.verificationStatus":
                        "verified"
                },
                {
                    sellerType: "fpo",
                    "fpoProfile.verificationStatus":
                        "verified"
                }
            ]
        }
    },

    {
        $lookup: {
            from: Category.collection.name,
            localField: "category",
            foreignField: "_id",
            as: "categoryInfo"
        }
    },

    { $unwind: "$categoryInfo" },

    {
        $match: {
            "categoryInfo.isActive": true
        }
    },

    {
        $project: {

            listingId: 1,
            title: 1,
            description: 1,
            cropName: 1,
            variety: 1,
            quantity: 1,
            availableQuantity: 1,
            minimumOrderQuantity: 1,
            unit: 1,
            pricePerUnit: 1,
            currency: 1,
            isNegotiable: 1,
            qualityGrade: 1,
            farmingType: 1,
            isOrganicCertified: 1,
            harvestDate: 1,
            expiryDate: 1,
            "location.district": 1,
            "location.state": 1,
            deliveryOptions: 1,
            tags: 1,
            status: 1,
            isFeatured: 1,
            views: 1,
            sellerType: 1,
            createdAt: 1,
            publishedAt: 1,

            seller: {
                _id: "$account._id",
                fullName: "$account.fullName",
                profileImage: "$account.profileImage"
            },

            category: {
                _id: "$categoryInfo._id",
                name: "$categoryInfo.name",
                slug: "$categoryInfo.slug"
            }
        }
    }
];

/* ==========================================
   Get Public Listing By ID
========================================== */

const getListingById = async (listingId) => {

    validateId(listingId);

    const [listing] = await Listing.aggregate(

        publicPipeline({

            ...publicFilter(),

            _id: new mongoose.Types.ObjectId(
                listingId
            )
        })
    );

    if (!listing) {
        throw new ApiError(404, "Listing not found");
    }

    return listing;
};

/* ==========================================
   Search and Filter Listings
========================================== */

const getAllListings = async (query = {}) => {

    const { page, limit, skip } = getPagination(query);

    const filter = publicFilter();

    if (query.category) {

        validateId(query.category);

        filter.category =
            new mongoose.Types.ObjectId(query.category);
    }

    if (query.state) {
        filter["location.state"] = String(query.state);
    }

    if (query.district) {
        filter["location.district"] =
            String(query.district);
    }

    if (query.cropName) {
        filter.cropName = String(query.cropName);
    }

    if (query.farmingType) {
        filter.farmingType = String(query.farmingType);
    }

    if (query.qualityGrade) {
        filter.qualityGrade = String(query.qualityGrade);
    }

    if (query.unit) {
        filter.unit = String(query.unit);
    }

    if (
        query.minPrice !== undefined ||
        query.maxPrice !== undefined
    ) {

        filter.pricePerUnit = {};

        for (const [field, operator] of [
            ["minPrice", "$gte"],
            ["maxPrice", "$lte"]
        ]) {

            if (query[field] !== undefined) {

                const price = Number(query[field]);

                if (!Number.isFinite(price) || price < 0) {
                    throw new ApiError(400, "Invalid price");
                }

                filter.pricePerUnit[operator] = price;
            }
        }

        if (
            filter.pricePerUnit.$gte !== undefined &&
            filter.pricePerUnit.$lte !== undefined &&
            filter.pricePerUnit.$gte >
                filter.pricePerUnit.$lte
        ) {
            throw new ApiError(400, "Invalid price range");
        }
    }

    if (query.search) {

        const search = String(query.search)
            .trim()
            .slice(0, 100);

        if (search) {
            filter.$text = { $search: search };
        }
    }

    const sortOptions = {

        latest: {
            createdAt: -1,
            _id: -1
        },

        price_asc: {
            pricePerUnit: 1,
            _id: 1
        },

        price_desc: {
            pricePerUnit: -1,
            _id: 1
        },

        popular: {
            views: -1,
            _id: -1
        }
    };

    const sort = Object.hasOwn(
        sortOptions,
        query.sort
    )
        ? sortOptions[query.sort]
        : sortOptions.latest;

    const pipeline = [

        ...publicPipeline(filter),

        {
            $facet: {

                listings: [
                    { $sort: sort },
                    { $skip: skip },
                    { $limit: limit }
                ],

                count: [
                    { $count: "total" }
                ]
            }
        }
    ];

    const [result] = await Listing.aggregate(pipeline);

    return {

        listings: result?.listings || [],

        pagination: getPaginationMeta(
            result?.count?.[0]?.total || 0,
            page,
            limit
        )
    };
};

/* ==========================================
   Get Seller Listings
========================================== */

const getMyListings = async (userId, query = {}) => {

    validateId(userId);

    const { page, limit, skip } = getPagination(query);

    const filter = {
        seller: userId,
        deletedAt: null
    };

    if (query.status) {
        filter.status = String(query.status);
    }

    const [listings, total] = await Promise.all([

        Listing.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),

        Listing.countDocuments(filter)
    ]);

    return {

        listings,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Update Draft Listing
========================================== */

const updateListing = async (
    userId,
    listingId,
    data
) => {

    await verifySeller(userId);

    validateId(listingId);

    const listing = await Listing.findOne({
        _id: listingId,
        seller: userId,
        deletedAt: null
    });

    if (!listing) {
        throw new ApiError(404, "Listing not found");
    }

    if (!["draft", "rejected"].includes(listing.status)) {
        throw new ApiError(
            409,
            "Only draft or rejected listings can be edited"
        );
    }

    const fields = getListingFields(data);

    if (!Object.keys(fields).length) {
        throw new ApiError(400, "No valid fields to update");
    }

    if (fields.category !== undefined) {
        await verifyCategory(fields.category);
    }

    for (const [key, value] of Object.entries(fields)) {

        if (key === "location") {

            for (const [field, fieldValue]
                of Object.entries(value)) {

                listing.set(
                    `location.${field}`,
                    fieldValue
                );
            }

        } else {

            listing.set(key, value);
        }
    }

    if (fields.quantity !== undefined) {
        listing.availableQuantity = listing.quantity;
    }

    listing.status = "draft";
    listing.isOrganicCertified = false;

    await listing.validate();

    const updates = {};

    for (const path of listing.modifiedPaths()) {

        if (!path.includes(".")) {
            updates[path] = listing.get(path);
        }
    }

    const updated = await Listing.findOneAndUpdate(
        {
            _id: listingId,
            seller: userId,
            deletedAt: null,
            status: { $in: ["draft", "rejected"] },
            updatedAt: listing.updatedAt
        },
        { $set: updates },
        { new: true, runValidators: true }
    );

    if (!updated) {
        throw new ApiError(
            409,
            "Listing changed. Please retry"
        );
    }

    return updated;
};

/* ==========================================
   Submit Listing for Approval
========================================== */

const publishListing = async (userId, listingId) => {

    await verifySeller(userId);

    validateId(listingId);

    const listing = await Listing.findOne({
        _id: listingId,
        seller: userId,
        deletedAt: null,
        status: { $in: ["draft", "rejected"] }
    });

    if (!listing) {
        throw new ApiError(
            404,
            "Eligible listing not found"
        );
    }

    await verifyCategory(listing.category);

    if (
        listing.expiryDate &&
        listing.expiryDate <= new Date()
    ) {
        throw new ApiError(400, "Listing has expired");
    }

    if (
        listing.availableQuantity <
        listing.minimumOrderQuantity
    ) {
        throw new ApiError(
            400,
            "Insufficient available quantity"
        );
    }

    await listing.validate();

    const updated = await Listing.findOneAndUpdate(
        {
            _id: listingId,
            seller: userId,
            status: { $in: ["draft", "rejected"] },
            deletedAt: null,
            updatedAt: listing.updatedAt
        },
        {
            $set: { status: "pending" }
        },
        { new: true, runValidators: true }
    );

    if (!updated) {
        throw new ApiError(
            409,
            "Listing changed. Please retry"
        );
    }

    return updated;
};

/* ==========================================
   Admin Listing Moderation
========================================== */

const moderateListing = async (
    adminId,
    listingId,
    decision
) => {

    validateId(adminId);
    validateId(listingId);

    const admin = await User.exists({
        _id: adminId,
        role: "admin",
        isActive: true,
        isBlocked: false,
        deletedAt: null
    });

    if (!admin) {
        throw new ApiError(403, "Admin access required");
    }

    if (!["approve", "reject"].includes(decision)) {
        throw new ApiError(400, "Invalid decision");
    }

    const listing = await Listing.findOne({
        _id: listingId,
        status: "pending",
        deletedAt: null
    });

    if (!listing) {
        throw new ApiError(404, "Pending listing not found");
    }

    if (decision === "approve") {

        await verifySeller(listing.seller);
        await verifyCategory(listing.category);

        if (
            listing.expiryDate &&
            listing.expiryDate <= new Date()
        ) {
            throw new ApiError(400, "Listing has expired");
        }

        if (
            listing.availableQuantity <
            listing.minimumOrderQuantity
        ) {
            throw new ApiError(400, "Insufficient stock");
        }

        await listing.validate();
    }

    const updated = await Listing.findOneAndUpdate(
        {
            _id: listingId,
            status: "pending",
            deletedAt: null,
            updatedAt: listing.updatedAt
        },
        {
            $set: {
                status: decision === "approve"
                    ? "active"
                    : "rejected",

                publishedAt: decision === "approve"
                    ? new Date()
                    : null
            }
        },
        { new: true, runValidators: true }
    );

    if (!updated) {
        throw new ApiError(
            409,
            "Listing changed. Please retry"
        );
    }

    return updated;
};

/* ==========================================
   Deactivate Listing
========================================== */

const deactivateListing = async (userId, listingId) => {

    validateId(userId);
    validateId(listingId);

    const listing = await Listing.findOneAndUpdate(
        {
            _id: listingId,
            seller: userId,
            deletedAt: null,
            status: { $in: ["active", "pending"] }
        },
        {
            $set: { status: "inactive" }
        },
        { new: true, runValidators: true }
    );

    if (!listing) {
        throw new ApiError(
            404,
            "Eligible listing not found"
        );
    }

    return listing;
};

/* ==========================================
   Soft Delete Listing
========================================== */

const deleteListing = async (userId, listingId) => {

    validateId(userId);
    validateId(listingId);

    const listing = await Listing.findOneAndUpdate(
        {
            _id: listingId,
            seller: userId,
            deletedAt: null,
            status: {
                $in: ["draft", "rejected"]
            }
        },
        {
            $set: {
                status: "inactive",
                deletedAt: new Date()
            }
        },
        { new: true, runValidators: true }
    );

    if (!listing) {
        throw new ApiError(
            409,
            "Listing cannot be deleted"
        );
    }

    return {
        message: "Listing deleted successfully"
    };
};

/* ==========================================
   Listing View Counter
========================================== */

const incrementViews = async (listingId) => {

    const listing = await getListingById(listingId);

    await Listing.updateOne(
        {
            ...publicFilter(),
            _id: listing._id
        },
        {
            $inc: { views: 1 }
        }
    );
};

/* ==========================================
   Expire Old Listings
========================================== */

const expireListings = async () => {

    const result = await Listing.updateMany(
        {
            status: { $in: ["active", "pending"] },
            deletedAt: null,
            expiryDate: { $lte: new Date() }
        },
        {
            $set: { status: "expired" }
        }
    );

    return {
        expiredListings: result.modifiedCount
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    createListing,
    getListingById,
    getAllListings,
    getMyListings,
    updateListing,
    publishListing,
    moderateListing,
    deactivateListing,
    deleteListing,
    incrementViews,
    expireListings
};
