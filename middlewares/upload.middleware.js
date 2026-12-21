const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { UPLOAD_DIRS, UPLOAD_LIMITS, HTTP_STATUS } = require('../config/constants');
const { sendError } = require('../utils/response');

const UPLOADS_ROOT = path.resolve(__dirname, '..', UPLOAD_DIRS.ROOT);

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const cleanupFilePath = (filePath) => {
  if (!filePath) return;
  fs.unlink(filePath, () => {});
};

const deleteStoredImage = (imageUrl) => {
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith(`/${UPLOAD_DIRS.ROOT}/`)) {
    return;
  }
  const relative = imageUrl.slice(`/${UPLOAD_DIRS.ROOT}/`.length);
  const resolved = path.resolve(UPLOADS_ROOT, relative);
  if (resolved.startsWith(UPLOADS_ROOT + path.sep)) {
    cleanupFilePath(resolved);
  }
};

const createStorage = (subDir) =>
  multer.diskStorage({
    destination: (req, file, cb) => {
      const targetDir = path.join(UPLOADS_ROOT, subDir);
      fs.mkdirSync(targetDir, { recursive: true });
      cb(null, targetDir);
    },
    filename: (req, file, cb) => {
      const ext = MIME_TO_EXT[file.mimetype] || path.extname(file.originalname || '').toLowerCase() || '.jpg';
      const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
      cb(null, uniqueName);
    },
  });

const imageFileFilter = (req, file, cb) => {
  if (!UPLOAD_LIMITS.ALLOWED_IMAGE_MIME_TYPES.includes(file.mimetype)) {
    const err = new Error('Only JPG, JPEG, PNG, and WEBP images are allowed');
    err.statusCode = HTTP_STATUS.BAD_REQUEST;
    return cb(err);
  }
  return cb(null, true);
};

const uploadSingleImage = (subDir) => {
  const uploader = multer({
    storage: createStorage(subDir),
    fileFilter: imageFileFilter,
    limits: { fileSize: UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES },
  }).single('image');

  return (req, res, next) => {
    uploader(req, res, (err) => {
      if (!err) return next();

      if (err instanceof multer.MulterError) {
        const message =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Image size cannot exceed 5MB'
            : err.message || 'Image upload failed';
        return sendError(res, { statusCode: HTTP_STATUS.BAD_REQUEST, message });
      }

      return sendError(res, {
        statusCode: err.statusCode || HTTP_STATUS.BAD_REQUEST,
        message: err.message || 'Image upload failed',
      });
    });
  };
};

module.exports = {
  uploadSingleImage,
  cleanupFilePath,
  deleteStoredImage,
};
