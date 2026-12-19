const { v2: cloudinary } = require("cloudinary");
const sharp = require("sharp");
const crypto = require("crypto");

const ApiError = require("../../utils/ApiError");

/* ==========================================
   Storage Constants
========================================== */

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;

const MAX_IMAGE_PIXELS = 25000000;

const ALLOWED_IMAGE_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp"
];

const ALLOWED_FORMATS = [
    "jpeg",
    "png",
    "webp"
];

const FOLDERS = Object.freeze({

    profile: "kisan-connect/profiles",

    listing: "kisan-connect/listings",

    fpo: "kisan-connect/fpo",

    document: "kisan-connect/documents",

    review: "kisan-connect/reviews",

    delivery: "kisan-connect/deliveries"
});

/* ==========================================
   Configure Cloudinary
========================================== */

const configureCloudinary = () => {

    const cloudName =
        process.env.CLOUDINARY_CLOUD_NAME;

    const apiKey =
        process.env.CLOUDINARY_API_KEY;

    const apiSecret =
        process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {

        throw new ApiError(
            503,
            "Cloudinary credentials not configured"
        );
    }

    cloudinary.config({

        cloud_name: cloudName,

        api_key: apiKey,

        api_secret: apiSecret,

        secure: true
    });

    return cloudinary;
};

/* ==========================================
   Validate Owner ID
========================================== */

const validateOwnerId = (ownerId) => {

    const value = String(ownerId || "");

    if (!/^[a-fA-F0-9]{24}$/.test(value)) {

        throw new ApiError(
            400,
            "Invalid storage owner ID"
        );
    }

    return value;
};

/* ==========================================
   Validate Folder
========================================== */

const getFolder = (category, ownerId) => {

    if (!Object.hasOwn(FOLDERS, category)) {

        throw new ApiError(
            400,
            "Invalid storage category"
        );
    }

    return `${FOLDERS[category]}/${validateOwnerId(ownerId)}`;
};

/* ==========================================
   Validate File Buffer
========================================== */

const validateFile = (file, maxSize) => {

    if (
        !file ||
        !Buffer.isBuffer(file.buffer) ||
        !file.buffer.length
    ) {

        throw new ApiError(
            400,
            "File is required"
        );
    }

    if (file.buffer.length > maxSize) {

        throw new ApiError(
            413,
            "File size exceeds allowed limit"
        );
    }

    return file;
};

/* ==========================================
   Validate Image Content
========================================== */

const validateImage = async (file) => {

    validateFile(file, MAX_IMAGE_SIZE);

    if (!ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {

        throw new ApiError(
            400,
            "Only JPEG, PNG and WebP images allowed"
        );
    }

    let metadata;

    try {

        metadata = await sharp(file.buffer, {

            limitInputPixels: MAX_IMAGE_PIXELS,

            failOn: "error"

        }).metadata();

    } catch (error) {

        throw new ApiError(
            400,
            "Invalid or corrupted image"
        );
    }

    if (
        !ALLOWED_FORMATS.includes(metadata.format) ||
        !metadata.width ||
        !metadata.height ||
        metadata.width * metadata.height >
            MAX_IMAGE_PIXELS ||
        (metadata.pages || 1) > 1
    ) {

        throw new ApiError(
            400,
            "Unsupported image content"
        );
    }

    const expectedMimeType = {

        jpeg: "image/jpeg",

        png: "image/png",

        webp: "image/webp"
    };

    if (
        expectedMimeType[metadata.format] !==
        file.mimetype
    ) {

        throw new ApiError(
            400,
            "Image content does not match file type"
        );
    }

    return metadata;
};

/* ==========================================
   Optimize Image
========================================== */

const optimizeImage = async (
    file,
    maxWidth = 1600,
    maxHeight = 1600
) => {

    await validateImage(file);

    try {

        const result = await sharp(file.buffer, {

            limitInputPixels: MAX_IMAGE_PIXELS,

            failOn: "error"
        })

            .rotate()

            .resize({

                width: maxWidth,

                height: maxHeight,

                fit: "inside",

                withoutEnlargement: true
            })

            .webp({

                quality: 85
            })

            .toBuffer({

                resolveWithObject: true
            });

        if (result.data.length > MAX_IMAGE_SIZE) {

            throw new ApiError(
                413,
                "Optimized image exceeds size limit"
            );
        }

        return {

            buffer: result.data,

            width: result.info.width,

            height: result.info.height,

            fileSize: result.data.length,

            mimeType: "image/webp"
        };

    } catch (error) {

        if (error instanceof ApiError) {

            throw error;
        }

        throw new ApiError(
            400,
            "Image processing failed"
        );
    }
};

/* ==========================================
   Upload Buffer To Cloudinary
========================================== */

const uploadBuffer = async (
    buffer,
    options
) => {

    const client = configureCloudinary();

    return new Promise((resolve, reject) => {

        const stream = client.uploader.upload_stream(
            options,
            (error, result) => {

                if (error || !result) {

                    console.error(
                        "Cloud upload failed:",
                        error?.http_code || "UPLOAD_ERROR"
                    );

                    return reject(
                        new ApiError(
                            503,
                            "Cloud upload failed"
                        )
                    );
                }

                resolve(result);
            }
        );

        stream.on("error", () => {

            reject(
                new ApiError(
                    503,
                    "Cloud upload stream failed"
                )
            );
        });

        stream.end(buffer);
    });
};

/* ==========================================
   Format Upload Result
========================================== */

const formatUploadResult = (result) => ({

    assetId: result.asset_id,

    publicId: result.public_id,

    imageUrl: result.secure_url,

    resourceType: result.resource_type,

    deliveryType: result.type,

    format: result.format,

    fileSize: result.bytes,

    width: result.width,

    height: result.height,

    version: result.version,

    uploadedAt: result.created_at
});

/* ==========================================
   Upload Public Image
   Internal Service Only
========================================== */

const uploadImage = async (
    file,
    category,
    ownerId
) => {

    if (
        !["profile", "listing", "fpo", "review"]
            .includes(category)
    ) {

        throw new ApiError(
            400,
            "Invalid public image category"
        );
    }

    const folder = getFolder(
        category,
        ownerId
    );

    const size = category === "profile" ||
        category === "fpo"
            ? 600
            : 1600;

    const image = await optimizeImage(
        file,
        size,
        size
    );

    const result = await uploadBuffer(
        image.buffer,
        {

            public_id:
                `${folder}/${crypto.randomUUID()}`,

            resource_type: "image",

            type: "upload",

            format: "webp",

            overwrite: false,

            timeout: 60000
        }
    );

    const client = configureCloudinary();

    const thumbnailUrl = client.url(
        result.public_id,
        {

            secure: true,

            resource_type: "image",

            type: "upload",

            version: result.version,

            format: "webp",

            transformation: [

                {
                    width: 300,

                    height: 300,

                    crop: "fit",

                    quality: "auto"
                }
            ]
        }
    );

    return {

        ...formatUploadResult(result),

        thumbnailUrl,

        mimeType: "image/webp"
    };
};

/* ==========================================
   Upload Profile Image
========================================== */

const uploadProfileImage = async (
    file,
    userId
) => {

    return uploadImage(
        file,
        "profile",
        userId
    );
};

/* ==========================================
   Upload Listing Image
========================================== */

const uploadListingImage = async (
    file,
    listingId
) => {

    return uploadImage(
        file,
        "listing",
        listingId
    );
};

/* ==========================================
   Upload Multiple Listing Images
========================================== */

const uploadListingImages = async (
    files,
    listingId
) => {

    validateOwnerId(listingId);

    if (
        !Array.isArray(files) ||
        !files.length ||
        files.length > 5
    ) {

        throw new ApiError(
            400,
            "Upload 1 to 5 listing images"
        );
    }

    const uploaded = [];

    try {

        for (const file of files) {

            const result =
                await uploadListingImage(
                    file,
                    listingId
                );

            uploaded.push(result);
        }

        return uploaded;

    } catch (error) {

        // Remove successfully uploaded files
        // if a later upload fails.

        await Promise.allSettled(

            uploaded.map(image =>

                deleteAsset(
                    image.publicId,
                    "listing",
                    listingId
                )
            )
        );

        throw error;
    }
};

/* ==========================================
   Upload FPO Logo
========================================== */

const uploadFpoLogo = async (
    file,
    fpoId
) => {

    return uploadImage(
        file,
        "fpo",
        fpoId
    );
};

/* ==========================================
   Upload Review Image
========================================== */

const uploadReviewImage = async (
    file,
    reviewId
) => {

    return uploadImage(
        file,
        "review",
        reviewId
    );
};

/* ==========================================
   Upload Private Image
========================================== */

const uploadPrivateImage = async (
    file,
    category,
    ownerId
) => {

    if (
        !["document", "delivery"]
            .includes(category)
    ) {

        throw new ApiError(
            400,
            "Invalid private storage category"
        );
    }

    const folder = getFolder(
        category,
        ownerId
    );

    const image = await optimizeImage(
        file,
        2000,
        2000
    );

    const result = await uploadBuffer(
        image.buffer,
        {

            public_id:
                `${folder}/${crypto.randomUUID()}`,

            resource_type: "image",

            type: "authenticated",

            format: "webp",

            overwrite: false,

            timeout: 60000
        }
    );

    // Do not expose private asset URLs publicly.

    return {

        assetId: result.asset_id,

        publicId: result.public_id,

        resourceType: result.resource_type,

        deliveryType: "authenticated",

        format: result.format,

        fileSize: result.bytes,

        mimeType: "image/webp",

        width: result.width,

        height: result.height,

        version: result.version
    };
};

/* ==========================================
   Upload Verification Document
========================================== */

const uploadDocument = async (
    file,
    userId
) => {

    validateFile(
        file,
        MAX_DOCUMENT_SIZE
    );

    // Image documents are supported.
    // PDF uploads remain disabled until
    // malware scanning is integrated.

    if (file.mimetype === "application/pdf") {

        throw new ApiError(
            415,
            "PDF upload is not enabled yet"
        );
    }

    return uploadPrivateImage(
        file,
        "document",
        userId
    );
};

/* ==========================================
   Upload Private Delivery Proof
========================================== */

const uploadDeliveryProof = async (
    file,
    deliveryId
) => {

    return uploadPrivateImage(
        file,
        "delivery",
        deliveryId
    );
};

/* ==========================================
   Validate Asset Scope
========================================== */

const validateAssetScope = (
    publicId,
    category,
    ownerId
) => {

    const folder = getFolder(
        category,
        ownerId
    );

    if (
        typeof publicId !== "string" ||
        !publicId.startsWith(`${folder}/`)
    ) {

        throw new ApiError(
            403,
            "Invalid asset scope"
        );
    }

    const filename = publicId.slice(
        folder.length + 1
    );

    if (
        !/^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/
            .test(filename)
    ) {

        throw new ApiError(
            400,
            "Invalid asset identifier"
        );
    }

    return publicId;
};

/* ==========================================
   Delete Asset
   Internal Service Only
========================================== */

const deleteAsset = async (
    publicId,
    category,
    ownerId
) => {

    validateAssetScope(
        publicId,
        category,
        ownerId
    );

    const client = configureCloudinary();

    const deliveryType =

        ["document", "delivery"].includes(category)

            ? "authenticated"

            : "upload";

    try {

        const result = await client.uploader.destroy(
            publicId,
            {

                resource_type: "image",

                type: deliveryType,

                invalidate: true
            }
        );

        if (
            !["ok", "not found"]
                .includes(result.result)
        ) {

            throw new Error(
                "Unexpected deletion result"
            );
        }

        return {

            success: true,

            alreadyDeleted:
                result.result === "not found"
        };

    } catch (error) {

        console.error(
            "Cloud deletion failed:",
            error.http_code || "DELETE_ERROR"
        );

        throw new ApiError(
            503,
            "Unable to delete cloud asset"
        );
    }
};

/* ==========================================
   Get Asset Metadata
   Internal Service Only
========================================== */

const getAssetMetadata = async (
    publicId,
    category,
    ownerId
) => {

    validateAssetScope(
        publicId,
        category,
        ownerId
    );

    const client = configureCloudinary();

    const deliveryType =

        ["document", "delivery"].includes(category)

            ? "authenticated"

            : "upload";

    try {

        const result = await client.api.resource(
            publicId,
            {

                resource_type: "image",

                type: deliveryType
            }
        );

        return {

            assetId: result.asset_id,

            publicId: result.public_id,

            resourceType: result.resource_type,

            deliveryType: result.type,

            format: result.format,

            fileSize: result.bytes,

            width: result.width,

            height: result.height,

            uploadedAt: result.created_at
        };

    } catch (error) {

        throw new ApiError(

            error.http_code === 404
                ? 404
                : 503,

            "Unable to retrieve cloud asset"
        );
    }
};

/* ==========================================
   Generate Temporary Private Download URL
   Call Only After Authorization
========================================== */

const getPrivateDownloadUrl = (
    publicId,
    category,
    ownerId,
    expiresIn = 300
) => {

    if (
        !["document", "delivery"]
            .includes(category)
    ) {

        throw new ApiError(
            400,
            "Invalid private asset category"
        );
    }

    validateAssetScope(
        publicId,
        category,
        ownerId
    );

    if (
        !Number.isInteger(expiresIn) ||
        expiresIn < 60 ||
        expiresIn > 900
    ) {

        throw new ApiError(
            400,
            "Invalid download expiry"
        );
    }

    const client = configureCloudinary();

    const expiresAt =
        Math.floor(Date.now() / 1000) +
        expiresIn;

    const url = client.utils.private_download_url(
        publicId,
        "webp",
        {

            resource_type: "image",

            type: "authenticated",

            expires_at: expiresAt,

            attachment: true
        }
    );

    return {

        url,

        expiresAt: new Date(
            expiresAt * 1000
        )
    };
};

/* ==========================================
   Verify Cloudinary Connection
========================================== */

const verifyCloudinaryConnection = async () => {

    const client = configureCloudinary();

    try {

        const result = await client.api.ping();

        return {

            connected: result.status === "ok",

            provider: "cloudinary"
        };

    } catch (error) {

        throw new ApiError(
            503,
            "Cloudinary connection failed"
        );
    }
};

/* ==========================================
   Exports
========================================== */

module.exports = {

    validateImage,

    optimizeImage,

    uploadProfileImage,

    uploadListingImage,

    uploadListingImages,

    uploadFpoLogo,

    uploadReviewImage,

    uploadDocument,

    uploadDeliveryProof,

    deleteAsset,

    getAssetMetadata,

    getPrivateDownloadUrl,

    verifyCloudinaryConnection
};
