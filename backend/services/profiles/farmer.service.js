const mongoose = require("mongoose");

const Farmer = require("../../models/profiles/farmer.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

const {
    generateFarmerId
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
   Verify Farmer Account
========================================== */

const verifyFarmerAccount = async (userId) => {

    validateId(userId);

    const user = await User.findById(userId);

    if (!user || user.deletedAt) {
        throw new ApiError(404, "User not found");
    }

    if (!user.isActive || user.isBlocked) {
        throw new ApiError(403, "Account unavailable");
    }

    if (user.role !== "farmer") {
        throw new ApiError(403, "Farmer access required");
    }

    return user;
};

/* ==========================================
   Allowed Profile Fields
========================================== */

const getProfileFields = (data) => {

    const fields = {};

    const allowedFields = [
        "farmingType",
        "crops",
        "farmingExperience",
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
            "village",
            "district",
            "state",
            "pincode"
        ]) {

            if (data.address[field] !== undefined) {
                fields.address[field] = data.address[field];
            }
        }
    }

    if (data.landDetails) {

        fields.landDetails = {};

        for (const field of [
            "totalLand",
            "unit",
            "ownershipType"
        ]) {

            if (data.landDetails[field] !== undefined) {
                fields.landDetails[field] =
                    data.landDetails[field];
            }
        }
    }

    return fields;
};

/* ==========================================
   Create Farmer Profile
========================================== */

const createFarmerProfile = async (userId, data) => {

    await verifyFarmerAccount(userId);

    const existingProfile = await Farmer.findOne({
        user: userId
    });

    if (existingProfile) {
        throw new ApiError(
            409,
            "Farmer profile already exists"
        );
    }

    try {

        return await Farmer.create({
            ...getProfileFields(data),
            user: userId,
            farmerId: generateFarmerId()
        });

    } catch (error) {

        if (error.code === 11000) {
            throw new ApiError(
                409,
                "Farmer profile already exists"
            );
        }

        throw error;
    }
};

/* ==========================================
   Get Own Farmer Profile
========================================== */

const getFarmerProfile = async (userId) => {

    await verifyFarmerAccount(userId);

    const farmer = await Farmer.findOne({
        user: userId
    }).populate(
        "user",
        "fullName email phone profileImage role"
    );

    if (!farmer) {
        throw new ApiError(404, "Farmer profile not found");
    }

    return farmer;
};

/* ==========================================
   Get Public Farmer Profile
========================================== */

const getFarmerById = async (farmerId) => {

    validateId(farmerId);

    const farmer = await Farmer.findOne({
        _id: farmerId,
        verificationStatus: "verified"
    })
        .select(
            "farmerId user address.district address.state " +
            "farmingType crops farmingExperience " +
            "verificationStatus trustScore averageRating " +
            "totalReviews"
        )
        .populate({
            path: "user",
            select: "fullName profileImage",
            match: {
                isActive: true,
                isBlocked: false,
                deletedAt: null,
                role: "farmer"
            }
        });

    if (!farmer || !farmer.user) {
        throw new ApiError(404, "Farmer not found");
    }

    return farmer;
};

/* ==========================================
   Update Farmer Profile
========================================== */

const updateFarmerProfile = async (userId, data) => {

    await verifyFarmerAccount(userId);

    const fields = getProfileFields(data);

    const updates = {};

    for (const [key, value] of Object.entries(fields)) {

        if (
            key === "address" ||
            key === "landDetails"
        ) {

            for (const [field, fieldValue]
                of Object.entries(value)) {

                updates[`${key}.${field}`] = fieldValue;
            }

        } else {

            updates[key] = value;
        }
    }

    if (!Object.keys(updates).length) {
        throw new ApiError(400, "No valid fields to update");
    }

    const farmer = await Farmer.findOneAndUpdate(
        { user: userId },
        { $set: updates },
        {
            new: true,
            runValidators: true
        }
    );

    if (!farmer) {
        throw new ApiError(404, "Farmer profile not found");
    }

    return farmer;
};

/* ==========================================
   Get All Verified Farmers
========================================== */

const getAllFarmers = async (query = {}) => {

    const { page, limit, skip } = getPagination(query);

    const filter = {
        verificationStatus: "verified"
    };

    if (query.state) {
        filter["address.state"] = String(query.state);
    }

    if (query.district) {
        filter["address.district"] = String(query.district);
    }

    if (query.farmingType) {
        filter.farmingType = String(query.farmingType);
    }

    if (query.crop) {
        filter.crops = String(query.crop);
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
                "account.role": "farmer"
            }
        },
        {
            $facet: {
                farmers: [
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
                            farmerId: 1,
                            "address.district": 1,
                            "address.state": 1,
                            farmingType: 1,
                            crops: 1,
                            farmingExperience: 1,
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

    const [result] = await Farmer.aggregate(pipeline);

    const farmers = result?.farmers || [];
    const total = result?.count?.[0]?.total || 0;

    return {
        farmers,
        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get Farmer Statistics
========================================== */

const getFarmerStats = async (userId) => {

    await verifyFarmerAccount(userId);

    const farmer = await Farmer.findOne({
        user: userId
    });

    if (!farmer) {
        throw new ApiError(404, "Farmer profile not found");
    }

    return {
        farmerId: farmer.farmerId,
        verificationStatus: farmer.verificationStatus,
        trustScore: farmer.trustScore,
        averageRating: farmer.averageRating,
        totalReviews: farmer.totalReviews,
        totalOrders: farmer.totalOrders,
        totalCrops: farmer.crops?.length || 0,
        farmingExperience: farmer.farmingExperience
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    createFarmerProfile,
    getFarmerProfile,
    getFarmerById,
    updateFarmerProfile,
    getAllFarmers,
    getFarmerStats
};
