const mongoose = require("mongoose");

const FPO = require("../../models/profiles/fpo.model");
const Farmer = require("../../models/profiles/farmer.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

const {
    generateFpoId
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
   Verify FPO Account
========================================== */

const verifyFpoAccount = async (userId) => {

    validateId(userId);

    const user = await User.findById(userId);

    if (!user || user.deletedAt) {
        throw new ApiError(404, "User not found");
    }

    if (!user.isActive || user.isBlocked) {
        throw new ApiError(403, "Account unavailable");
    }

    if (user.role !== "fpo") {
        throw new ApiError(403, "FPO access required");
    }

    return user;
};

/* ==========================================
   Allowed Profile Fields
========================================== */

const getProfileFields = (data) => {

    const fields = {};

    const allowedFields = [
        "organizationName",
        "registrationNumber",
        "registrationDate",
        "organizationType",
        "description",
        "gstNumber",
        "majorCrops"
    ];

    for (const field of allowedFields) {

        if (data[field] !== undefined) {
            fields[field] = data[field];
        }
    }

    const nestedFields = {

        contactPerson: [
            "name",
            "designation",
            "phone",
            "email"
        ],

        address: [
            "village",
            "district",
            "state",
            "pincode"
        ],

        storageCapacity: [
            "quantity",
            "unit"
        ]
    };

    for (const [key, allowed]
        of Object.entries(nestedFields)) {

        if (data[key]) {

            fields[key] = {};

            for (const field of allowed) {

                if (data[key][field] !== undefined) {

                    fields[key][field] =
                        data[key][field];
                }
            }
        }
    }

    return fields;
};

/* ==========================================
   Create FPO Profile
========================================== */

const createFpoProfile = async (userId, data) => {

    await verifyFpoAccount(userId);

    const existingProfile = await FPO.findOne({
        user: userId
    });

    if (existingProfile) {

        throw new ApiError(
            409,
            "FPO profile already exists"
        );
    }

    try {

        return await FPO.create({

            ...getProfileFields(data),

            user: userId,

            fpoId: generateFpoId()
        });

    } catch (error) {

        if (error.code === 11000) {

            throw new ApiError(
                409,
                "FPO profile or registration number already exists"
            );
        }

        throw error;
    }
};

/* ==========================================
   Get Own FPO Profile
========================================== */

const getFpoProfile = async (userId) => {

    await verifyFpoAccount(userId);

    const fpo = await FPO.findOne({
        user: userId
    }).populate(
        "user",
        "fullName email phone profileImage role"
    );

    if (!fpo) {
        throw new ApiError(404, "FPO profile not found");
    }

    return fpo;
};

/* ==========================================
   Get Public FPO Profile
========================================== */

const getFpoById = async (fpoId) => {

    validateId(fpoId);

    const fpo = await FPO.findOne({
        _id: fpoId,
        verificationStatus: "verified"
    })
        .select(
            "fpoId user organizationName organizationType " +
            "description logo majorCrops storageCapacity " +
            "address.district address.state verificationStatus " +
            "trustScore averageRating totalReviews"
        )
        .populate({

            path: "user",

            select: "fullName profileImage",

            match: {
                role: "fpo",
                isActive: true,
                isBlocked: false,
                deletedAt: null
            }
        })
        .lean();

    if (!fpo || !fpo.user) {
        throw new ApiError(404, "FPO not found");
    }

    return fpo;
};

/* ==========================================
   Update FPO Profile
========================================== */

const updateFpoProfile = async (userId, data) => {

    await verifyFpoAccount(userId);

    const fields = getProfileFields(data);

    const updates = {};

    for (const [key, value] of Object.entries(fields)) {

        if ([
            "address",
            "contactPerson",
            "storageCapacity"
        ].includes(key)) {

            for (const [field, fieldValue]
                of Object.entries(value)) {

                updates[`${key}.${field}`] = fieldValue;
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
       Identity Re-verification
    ====================================== */

    const identityFields = [
        "organizationName",
        "organizationType",
        "registrationNumber",
        "registrationDate",
        "gstNumber"
    ];

    const identityChanged = Object.keys(updates).some(
        key =>
            identityFields.includes(key) ||
            key.startsWith("address.") ||
            key.startsWith("contactPerson.")
    );

    if (identityChanged) {

        updates.verificationStatus = "pending";

        updates.verifiedAt = null;
    }

    try {

        const fpo = await FPO.findOneAndUpdate(
            { user: userId },
            { $set: updates },
            {
                new: true,
                runValidators: true
            }
        );

        if (!fpo) {

            throw new ApiError(
                404,
                "FPO profile not found"
            );
        }

        return fpo;

    } catch (error) {

        if (error.code === 11000) {

            throw new ApiError(
                409,
                "Registration number already exists"
            );
        }

        throw error;
    }
};

/* ==========================================
   Get All Verified FPOs
========================================== */

const getAllFpos = async (query = {}) => {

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

    if (query.organizationType) {

        filter.organizationType =
            String(query.organizationType);
    }

    if (query.crop) {
        filter.majorCrops = String(query.crop);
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
                "account.role": "fpo",
                "account.isActive": true,
                "account.isBlocked": false,
                "account.deletedAt": null
            }
        },

        {
            $facet: {

                fpos: [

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

                            fpoId: 1,

                            organizationName: 1,

                            organizationType: 1,

                            description: 1,

                            logo: 1,

                            majorCrops: 1,

                            storageCapacity: 1,

                            "address.district": 1,

                            "address.state": 1,

                            verificationStatus: 1,

                            trustScore: 1,

                            averageRating: 1,

                            totalReviews: 1,

                            totalMembers: {
                                $size: {
                                    $ifNull: ["$members", []]
                                }
                            },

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

    const [result] = await FPO.aggregate(pipeline);

    const fpos = result?.fpos || [];

    const total = result?.count?.[0]?.total || 0;

    return {

        fpos,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Get FPO Members
========================================== */

const getFpoMembers = async (userId, query = {}) => {

    await verifyFpoAccount(userId);

    const fpo = await FPO.findOne({
        user: userId
    }).select("members");

    if (!fpo) {

        throw new ApiError(
            404,
            "FPO profile not found"
        );
    }

    const { page, limit, skip } = getPagination(query);

    const pipeline = [

        {
            $match: {
                _id: {
                    $in: fpo.members || []
                }
            }
        },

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
                "account.role": "farmer",
                "account.isActive": true,
                "account.isBlocked": false,
                "account.deletedAt": null
            }
        },

        {
            $facet: {

                members: [

                    {
                        $sort: {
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

                            verificationStatus: 1,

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

    return {

        members: result?.members || [],

        pagination: getPaginationMeta(
            result?.count?.[0]?.total || 0,
            page,
            limit
        )
    };
};

/* ==========================================
   Get FPO Statistics
========================================== */

const getFpoStats = async (userId) => {

    await verifyFpoAccount(userId);

    const fpo = await FPO.findOne({
        user: userId
    });

    if (!fpo) {

        throw new ApiError(
            404,
            "FPO profile not found"
        );
    }

    return {

        fpoId: fpo.fpoId,

        organizationName: fpo.organizationName,

        organizationType: fpo.organizationType,

        verificationStatus: fpo.verificationStatus,

        totalMembers: fpo.members?.length || 0,

        totalCrops: fpo.majorCrops?.length || 0,

        storageCapacity: fpo.storageCapacity,

        trustScore: fpo.trustScore,

        averageRating: fpo.averageRating,

        totalReviews: fpo.totalReviews,

        totalOrders: fpo.totalOrders
    };
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    createFpoProfile,
    getFpoProfile,
    getFpoById,
    updateFpoProfile,
    getAllFpos,
    getFpoMembers,
    getFpoStats
};
