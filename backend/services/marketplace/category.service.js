const mongoose = require("mongoose");

const Category = require("../../models/marketplace/category.model");
const User = require("../../models/auth/user.model");

const ApiError = require("../../utils/ApiError");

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
   Verify Admin Account
========================================== */

const verifyAdmin = async (userId) => {

    validateId(userId);

    const admin = await User.findOne({
        _id: userId,
        role: "admin",
        isActive: true,
        isBlocked: false,
        deletedAt: null
    });

    if (!admin) {
        throw new ApiError(403, "Admin access required");
    }

    return admin;
};

/* ==========================================
   Allowed Category Fields
========================================== */

const getCategoryFields = (data) => {

    const fields = {};

    const allowed = [
        "name",
        "slug",
        "description",
        "parentCategory",
        "image",
        "icon",
        "isFeatured",
        "displayOrder"
    ];

    for (const field of allowed) {

        if (data[field] !== undefined) {
            fields[field] = data[field];
        }
    }

    return fields;
};

/* ==========================================
   Generate Category Slug
========================================== */

const generateSlug = (value) => {

    const slug = String(value)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");

    if (!slug) {

        throw new ApiError(
            400,
            "Provide a valid English category slug"
        );
    }

    return slug;
};

/* ==========================================
   Validate Parent Category
========================================== */

const validateParent = async (
    parentId,
    categoryId = null
) => {

    if (parentId === null) return;

    validateId(parentId);

    let currentId = parentId;

    const visited = new Set();

    while (currentId) {

        const id = String(currentId);

        if (
            visited.has(id) ||
            id === String(categoryId)
        ) {

            throw new ApiError(
                400,
                "Circular category hierarchy is not allowed"
            );
        }

        visited.add(id);

        if (visited.size > 50) {

            throw new ApiError(
                400,
                "Category hierarchy is too deep"
            );
        }

        const parent = await Category.findOne({
            _id: currentId,
            isActive: true
        }).select("parentCategory");

        if (!parent) {

            throw new ApiError(
                404,
                "Active parent category not found"
            );
        }

        currentId = parent.parentCategory;
    }
};

/* ==========================================
   Create Category
========================================== */

const createCategory = async (adminId, data) => {

    await verifyAdmin(adminId);

    const fields = getCategoryFields(data);

    if (
        typeof fields.name !== "string" ||
        !fields.name.trim()
    ) {
        throw new ApiError(400, "Category name is required");
    }

    fields.slug = generateSlug(
        fields.slug || fields.name
    );

    if (fields.parentCategory != null) {

        await validateParent(fields.parentCategory);
    }

    try {

        return await Category.create({
            ...fields,
            createdBy: adminId
        });

    } catch (error) {

        if (error.code === 11000) {

            throw new ApiError(
                409,
                "Category name or slug already exists"
            );
        }

        throw error;
    }
};

/* ==========================================
   Get Category By ID
========================================== */

const getCategoryById = async (categoryId) => {

    validateId(categoryId);

    const category = await Category.findOne({
        _id: categoryId,
        isActive: true
    })
        .select("-createdBy")
        .populate(
            "parentCategory",
            "name slug"
        );

    if (!category) {

        throw new ApiError(
            404,
            "Category not found"
        );
    }

    return category;
};

/* ==========================================
   Get Category By Slug
========================================== */

const getCategoryBySlug = async (slug) => {

    const category = await Category.findOne({
        slug: generateSlug(slug),
        isActive: true
    }).select("-createdBy");

    if (!category) {

        throw new ApiError(
            404,
            "Category not found"
        );
    }

    return category;
};

/* ==========================================
   Get All Active Categories
========================================== */

const getAllCategories = async (query = {}) => {

    const { page, limit, skip } = getPagination(query);

    const filter = {
        isActive: true
    };

    if (query.parentCategory === "root") {

        filter.parentCategory = null;

    } else if (query.parentCategory) {

        validateId(query.parentCategory);

        filter.parentCategory = query.parentCategory;
    }

    if (
        query.isFeatured === true ||
        query.isFeatured === "true"
    ) {

        filter.isFeatured = true;
    }

    if (query.search) {

        const search = String(query.search)
            .trim()
            .slice(0, 100)
            .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        if (search) {

            filter.$or = [
                {
                    name: {
                        $regex: search,
                        $options: "i"
                    }
                },
                {
                    slug: {
                        $regex: search,
                        $options: "i"
                    }
                }
            ];
        }
    }

    const [categories, total] = await Promise.all([

        Category.find(filter)
            .select("-createdBy")
            .sort({
                displayOrder: 1,
                name: 1,
                _id: 1
            })
            .skip(skip)
            .limit(limit)
            .lean(),

        Category.countDocuments(filter)
    ]);

    return {

        categories,

        pagination: getPaginationMeta(
            total,
            page,
            limit
        )
    };
};

/* ==========================================
   Update Category
========================================== */

const updateCategory = async (
    adminId,
    categoryId,
    data
) => {

    await verifyAdmin(adminId);

    validateId(categoryId);

    const updates = getCategoryFields(data);

    if (!Object.keys(updates).length) {

        throw new ApiError(
            400,
            "No valid fields to update"
        );
    }

    if (updates.slug !== undefined) {

        updates.slug = generateSlug(updates.slug);
    }

    if (updates.parentCategory !== undefined) {

        await validateParent(
            updates.parentCategory,
            categoryId
        );
    }

    try {

        const category = await Category.findByIdAndUpdate(
            categoryId,
            { $set: updates },
            {
                new: true,
                runValidators: true
            }
        );

        if (!category) {

            throw new ApiError(
                404,
                "Category not found"
            );
        }

        return category;

    } catch (error) {

        if (error.code === 11000) {

            throw new ApiError(
                409,
                "Category name or slug already exists"
            );
        }

        throw error;
    }
};

/* ==========================================
   Deactivate Category
========================================== */

const deleteCategory = async (
    adminId,
    categoryId
) => {

    await verifyAdmin(adminId);

    validateId(categoryId);

    const category = await Category.findById(categoryId);

    if (!category) {

        throw new ApiError(
            404,
            "Category not found"
        );
    }

    const hasChildren = await Category.exists({
        parentCategory: categoryId,
        isActive: true
    });

    if (hasChildren) {

        throw new ApiError(
            409,
            "Deactivate child categories first"
        );
    }

    category.isActive = false;

    await category.save();

    return {
        message: "Category deactivated successfully"
    };
};

/* ==========================================
   Restore Category
========================================== */

const restoreCategory = async (
    adminId,
    categoryId
) => {

    await verifyAdmin(adminId);

    validateId(categoryId);

    const category = await Category.findById(categoryId);

    if (!category) {

        throw new ApiError(
            404,
            "Category not found"
        );
    }

    if (category.parentCategory) {

        await validateParent(
            category.parentCategory,
            categoryId
        );
    }

    category.isActive = true;

    await category.save();

    return category;
};

/* ==========================================
   Get Category Tree
========================================== */

const getCategoryTree = async () => {

    const categories = await Category.find({
        isActive: true
    })
        .select("-createdBy")
        .sort({
            displayOrder: 1,
            name: 1,
            _id: 1
        })
        .lean();

    const map = new Map();

    const roots = [];

    for (const category of categories) {

        map.set(String(category._id), {
            ...category,
            children: []
        });
    }

    for (const category of categories) {

        const node = map.get(String(category._id));

        if (!category.parentCategory) {

            roots.push(node);

        } else {

            const parent = map.get(
                String(category.parentCategory)
            );

            if (parent) {
                parent.children.push(node);
            }
        }
    }

    return roots;
};

/* ==========================================
   Exports
========================================== */

module.exports = {
    createCategory,
    getCategoryById,
    getCategoryBySlug,
    getAllCategories,
    updateCategory,
    deleteCategory,
    restoreCategory,
    getCategoryTree
};
