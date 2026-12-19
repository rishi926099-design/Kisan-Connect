const mongoose = require("mongoose");

const Buyer = require("../../models/profiles/buyer.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

const {
    generateBuyerId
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
   Verify Buyer Account
========================================== */

const verifyBuyerAccount = async (userId) => {

    validateId(userId);

    const user = await User.findById(userId);

    if (!user || user.deletedAt) {
        throw new ApiError(404, "User not found");
    }

    if (!user.isActive || user.isBlocked) {
        throw new ApiError(403, "Account unavailable");
    }

    if (user.role !== "buyer") {
        throw new ApiError(403, "Buyer access required");
    }

    return user;
};

/* ==========================================
   Allowed Profile Fields
========================================== */

const getProfileFields = (data) => {

    const fields = {};

    const allowedFields = [
        "buyerType",
        "businessName",
        "gstNumber",
        "preferredCategories",
        "preferredLanguage"
    ];

    for (const field of allowedFields) {

        if (data[field] !== undefined) {
            fields[field] = data[field];
        }
    }

    if (data.address) {

        fields.address = {};

        for (const field of [
            "street",
            "city",
            "district",
            "state",
            "pincode"
        ]) {

            if (data.address[field] !== undefined) {

                fields.address[field] =
                    data.address[field];
            }
        }
    }

    return fields;
};

/* ==========================================
   Create Buyer Profile
========================================== */

const createBuyerProfile = async (userId, data) => {

    await verifyBuyerAccount(userId);

    const existingProfile = await Buyer.findOne({
        user: userId
    });

    if (existingProfile) {

        throw new ApiError(
            409,
            "Buyer profile already exists"
        );
    }

    try {

        return await Buyer.create({
            ...getProfileFields(data),
            user: userId,
            buyerId: generateBuyerId()
        });

    } catch (error) {

        if (error.code === 11000) {

            throw new ApiError(
                409,
                "Buyer profile already exists"
            );
        }

        throw error;
    }
};

/* ==========================================
   Get Own Buyer Profile
========================================== */

const getBuyerProfile = async (userId) => {

    await verifyBuyerAccount(userId);

    const buyer = await Buyer.findOne({
        user: userId
    }).populate(
        "user",
        "fullName email phone profileImage role"
    );

    if (!buyer) {

        throw new ApiError(
            404,
            "Buyer profile not found"
        );
    }

    return buyer;
};

/* ==========================================
   Get Public Buyer Profile
========================================== */

const getBuyerById = async (buyerId) => {

    validateId(buyerId);

    const buyer = await Buyer.findOne({
        _id: buyerId,
        verificationStatus: "verified"
    })
        .select(
            "buyerId user buyerType businessName " +
            "address.city address.district address.state " +
            "preferredCategories verificationStatus " +
            "trustScore averageRating totalReviews"
        )
        .populate({
            path: "user",
            select: "fullName profileImage",
            match: {
                isActive: true,
                isBlocked: false,
                deletedAt: null,
                role: "buyer"
            }
        });

    if (!buyer || !buyer.user) {

        throw new ApiError(
            404,
            "Buyer not found"
        );
    }

    return buyer;
};

/* ==========================================
   Update Buyer Profile
========================================== */

const updateBuyerProfile = async (userId, data) => {

    await verifyBuyerAccount(userId);

    const fields = getProfileFields(data);

    const updates = {};

    for (const [key, value] of Object.entries(fields)) {

        if (key === "address") {

            for (const [field, fieldValue]
                of Object.entries(value)) {

                updates[`address.${field}`] =
                    fieldValue;
            }

        } else {

            updates[key] = value;
        }
    }

    if (!Object.keys(updates).length) {

        throw new ApiError(
            400,
            "No valid fields to update"
        );
    }

    /* ======================================
       Reset Verification for Identity Changes
    ====================================== */

    const identityFields = [
        "buyerType",
        "businessName",
        "gstNumber",
        "address.street",
        "address.city",
        "address.district",
        "address.state",
        "address.pincode"
    ];

    const identityChanged = identityFields.some(
        field => Object.hasOwn(updates, field)
    );

    if (identityChanged) {

        updates.verificationStatus = "pending";
        updates.verifiedAt = null;
    }

    const buyer = await Buyer.findOneAndUpdate(
        { user: userId },
        { $set: updates },
        {
            new: true,
            runValidators: true
        }
    );

    if (!buyer) {

        throw new ApiError(
            404,
            "Buyer profile not found"
        );
    }

    return buyer;
};

/* ==========================================
   Get All Verified Buyers
========================================== */

const getAllBuyers = async (query = {}) => {

    const { page, limit, skip } = getPagination(query);

    const filter = {
        verificationStatus: "verified"
    };

    if (query.buyerType) {
        filter.buyerType = String(query.buyerType);
    }

    if (query.state) {
        filter["address.state"] = String(query.state);
    }

    if (query.district) {
        filter["address.district"] =
            String(query.district);
    }

    if (query.city) {
        filter["address.city"] = String(query.city);
    }

    if (query.category) {

        validateId(query.category);

        filter.preferredCategories =
            new mongoose.Types.ObjectId(query.category);
    }

    const pipeline = [
        { $match: filter },

        {
            $lookup: {
                from: User.collection.name,
                localField: "user",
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
                "account.role": "buyer"
            }
        },

        {
            $facet: {

                buyers: [

                    {
                        $sort: {
                            trustScore: -1,
                            createdAt: -1,
                            _id: -1
                        }
                    },

                    { $skip: skip },

                    { $limit: limit },

                    {
                        $project: {
                            buyerId: 1,
                            buyerType: 1,
                            businessName: 1,
                            "address.city": 1,
                            "address.district": 1,
                            "address.state": 1,
                            preferredCategories: 1,
                            verificationStatus: 1,
                            trustScore: 1,
                            averageRating: 1,
                            totalReviews: 1,
                            user: {
                                _id: "$account._id",
                                fullName: "$account.fullName",
                                profileImage: "$account.profileImage"
                            }
                        }
                    }
                ],

                count: [
                    { $count: "total" }
                ]
            }
        }
    ];

    const [result] = await Buyer.aggregate(pipeline);

    const buyers = result?.buyers || [];

    const total = result?.count?.[0]?.total || 0;

    return {
        buyers,
        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get Buyer Statistics
========================================== */

const getBuyerStats = async (userId) => {

    await verifyBuyerAccount(userId);

    const buyer = await Buyer.findOne({
        user: userId
    });

    if (!buyer) {

        throw new ApiError(
            404,
            "Buyer profile not found"
        );
    }

    const totalOrders = buyer.totalOrders || 0;

    const completedOrders = buyer.completedOrders || 0;

    const cancelledOrders = buyer.cancelledOrders || 0;

    const completionRate = totalOrders > 0
        ? Number(
            ((completedOrders / totalOrders) * 100)
                .toFixed(2)
        )
        : 0;

    return {
        buyerId: buyer.buyerId,
        buyerType: buyer.buyerType,
        verificationStatus: buyer.verificationStatus,
        trustScore: buyer.trustScore,
        averageRating: buyer.averageRating,
        totalReviews: buyer.totalReviews,
        totalOrders,
        completedOrders,
        cancelledOrders,
        completionRate
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    createBuyerProfile,
    getBuyerProfile,
    getBuyerById,
    updateBuyerProfile,
    getAllBuyers,
    getBuyerStats
};
