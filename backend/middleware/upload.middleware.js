const multer = require("multer");
const ApiError = require("../utils/ApiError");


// Allowed file types

const IMAGE_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp"
];

const DOCUMENT_TYPES = [
    ...IMAGE_TYPES,
    "application/pdf"
];


// Temporary memory storage

const storage = multer.memoryStorage();


// Reusable upload configuration

const createUploader = ({
    allowedTypes,
    maxSize,
    maxFiles
}) => {

    return multer({
        storage,

        limits: {
            fileSize: maxSize,
            files: maxFiles,
            fields: 20,
            fieldSize: 64 * 1024,
            parts: maxFiles + 20
        },

        fileFilter: (req, file, cb) => {

            if (!allowedTypes.includes(file.mimetype)) {
                return cb(
                    new ApiError(
                        400,
                        "Unsupported file type"
                    )
                );
            }

            cb(null, true);
        }
    });
};


// Image upload configuration

const imageUploader = createUploader({
    allowedTypes: IMAGE_TYPES,
    maxSize: 5 * 1024 * 1024,
    maxFiles: 5
});


// Document upload configuration

const documentUploader = createUploader({
    allowedTypes: DOCUMENT_TYPES,
    maxSize: 10 * 1024 * 1024,
    maxFiles: 3
});


// Handle Multer errors

const handleUpload = (middleware) => {

    return (req, res, next) => {

        middleware(req, res, (error) => {

            if (!error) {
                return next();
            }

            if (error instanceof multer.MulterError) {

                if (error.code === "LIMIT_FILE_SIZE") {
                    return next(
                        new ApiError(413, "File size limit exceeded")
                    );
                }

                if (error.code === "LIMIT_FILE_COUNT") {
                    return next(
                        new ApiError(400, "Too many files uploaded")
                    );
                }

                if (error.code === "LIMIT_UNEXPECTED_FILE") {
                    return next(
                        new ApiError(400, "Unexpected file field or too many files")
                    );
                }

                return next(
                    new ApiError(400, "File upload failed")
                );
            }

            next(error);
        });
    };
};


// Profile picture

const uploadProfileImage = handleUpload(
    imageUploader.single("profileImage")
);


// Marketplace listing images

const uploadListingImages = handleUpload(
    imageUploader.array("images", 5)
);


// FPO organization logo

const uploadFpoLogo = handleUpload(
    imageUploader.single("logo")
);


// Verification documents

const uploadDocuments = handleUpload(
    documentUploader.array("documents", 3)
);


// Delivery proof

const uploadDeliveryProof = handleUpload(
    imageUploader.single("proof")
);


// Review images

const uploadReviewImages = handleUpload(
    imageUploader.array("images", 5)
);


module.exports = {
    uploadProfileImage,
    uploadListingImages,
    uploadFpoLogo,
    uploadDocuments,
    uploadDeliveryProof,
    uploadReviewImages
};