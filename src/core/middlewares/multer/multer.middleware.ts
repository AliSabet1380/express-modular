import multer from "multer";
import type { StorageEngine, FileFilterCallback } from "multer";
import type { Request } from "express";
import path from "path";
import fs from "fs";
import sharp from "sharp";

export interface MulterConfig {
  destination?: string;
  maxFileSize?: number; // in bytes
  allowedMimeTypes?: string[];
  fileNamePrefix?: string;
  preserveOriginalName?: boolean;
}

export interface SharpConfig {
  enabled?: boolean;
  resize?: {
    width?: number;
    height?: number;
    fit?: "cover" | "contain" | "fill" | "inside" | "outside";
  };
  format?: "jpeg" | "png" | "webp" | "avif";
  quality?: number;
  withoutEnlargement?: boolean;
}

interface ProcessedFile extends Express.Multer.File {
  optimized?: boolean;
  originalSize?: number;
  optimizedSize?: number;
}

class MulterMiddleware {
  private defaultConfig: MulterConfig = {
    destination: "./storage",
    maxFileSize: 10 * 1024 * 1024, // 10MB
    allowedMimeTypes: ["image/jpeg", "image/png", "image/gif", "image/webp"],
    fileNamePrefix: "",
    preserveOriginalName: false,
  };

  private defaultSharpConfig: SharpConfig = {
    enabled: true,
    quality: 80,
    format: "webp",
    withoutEnlargement: true,
  };

  constructor() {
    this.ensureStorageExists(this.defaultConfig.destination!);
  }

  private ensureStorageExists(destination: string): void {
    if (!fs.existsSync(destination)) {
      fs.mkdirSync(destination, { recursive: true });
      console.log(`✓ Storage directory created: ${destination}`);
    }
  }

  private generateFileName(
    originalName: string,
    prefix: string,
    preserveOriginal: boolean
  ): string {
    if (preserveOriginal) {
      return `${prefix}${originalName}`;
    }

    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 8);
    const ext = path.extname(originalName);
    const nameWithoutExt = path.basename(originalName, ext);

    return `${prefix}${nameWithoutExt}-${timestamp}-${random}${ext}`;
  }

  private createStorage(config: MulterConfig): StorageEngine {
    return multer.diskStorage({
      destination: (req, file, cb) => {
        const dest = config.destination || this.defaultConfig.destination!;
        this.ensureStorageExists(dest);
        cb(null, dest);
      },
      filename: (req, file, cb) => {
        const fileName = this.generateFileName(
          file.originalname,
          config.fileNamePrefix || "",
          config.preserveOriginalName || false
        );
        cb(null, fileName);
      },
    });
  }

  private createFileFilter(
    allowedMimeTypes?: string[]
  ): (req: Request, file: Express.Multer.File, cb: FileFilterCallback) => void {
    return (req, file, cb) => {
      const allowed =
        allowedMimeTypes || this.defaultConfig.allowedMimeTypes || [];

      if (allowed.length === 0 || allowed.includes(file.mimetype)) {
        cb(null, true);
      } else {
        cb(
          new Error(
            `Invalid file type. Allowed types: ${allowed.join(", ")}`
          ) as any
        );
      }
    };
  }

  private async optimizeImage(
    filePath: string,
    sharpConfig: SharpConfig
  ): Promise<{ originalSize: number; optimizedSize: number }> {
    const originalSize = fs.statSync(filePath).size;

    if (!sharpConfig.enabled) {
      return { originalSize, optimizedSize: originalSize };
    }

    const config = { ...this.defaultSharpConfig, ...sharpConfig };
    let transformer = sharp(filePath);

    // Apply resize if configured
    if (config.resize) {
      transformer = transformer.resize({
        width: config.resize.width,
        height: config.resize.height,
        fit: config.resize.fit || "cover",
        withoutEnlargement: config.withoutEnlargement,
      });
    }

    // Apply format and quality
    switch (config.format) {
      case "jpeg":
        transformer = transformer.jpeg({ quality: config.quality });
        break;
      case "png":
        transformer = transformer.png({ quality: config.quality });
        break;
      case "webp":
        transformer = transformer.webp({ quality: config.quality });
        break;
      case "avif":
        transformer = transformer.avif({ quality: config.quality });
        break;
    }

    // Save optimized image
    const ext = path.extname(filePath);
    const newExt = `.${config.format}`;
    const optimizedPath =
      ext !== newExt ? filePath.replace(ext, newExt) : filePath;

    await transformer.toFile(
      optimizedPath === filePath ? `${filePath}.tmp` : optimizedPath
    );

    // Replace original if same path
    if (optimizedPath === filePath) {
      fs.unlinkSync(filePath);
      fs.renameSync(`${filePath}.tmp`, filePath);
    } else if (ext !== newExt) {
      // Remove original if format changed
      fs.unlinkSync(filePath);
    }

    const optimizedSize = fs.statSync(optimizedPath).size;

    return { originalSize, optimizedSize };
  }

  single(
    fieldName: string,
    multerConfig: MulterConfig = {},
    sharpConfig: SharpConfig = {}
  ) {
    const config = { ...this.defaultConfig, ...multerConfig };
    const storage = this.createStorage(config);

    const upload = multer({
      storage,
      limits: { fileSize: config.maxFileSize },
      fileFilter: this.createFileFilter(config.allowedMimeTypes),
    }).single(fieldName);

    return async (req: Request, res: any, next: any) => {
      upload(req, res, async (err: any) => {
        if (err) {
          return next(err);
        }

        if (req.file) {
          const file = req.file as ProcessedFile;

          // Optimize image if it's an image file
          if (
            file.mimetype.startsWith("image/") &&
            (sharpConfig.enabled ?? this.defaultSharpConfig.enabled)
          ) {
            try {
              const { originalSize, optimizedSize } = await this.optimizeImage(
                file.path,
                sharpConfig
              );

              file.optimized = true;
              file.originalSize = originalSize;
              file.optimizedSize = optimizedSize;

              // Update filename if format changed
              const newFormat = sharpConfig.format || "webp";
              const ext = path.extname(file.filename);
              const newExt = `.${newFormat}`;

              if (ext !== newExt) {
                file.filename = file.filename.replace(ext, newExt);
                file.path = file.path.replace(ext, newExt);
              }

              console.log(
                `✓ Image optimized: ${originalSize} → ${optimizedSize} bytes (${Math.round(
                  (1 - optimizedSize / originalSize) * 100
                )}% reduction)`
              );
            } catch (error) {
              console.error("✗ Image optimization failed:", error);
            }
          }
        }

        next();
      });
    };
  }

  multiple(
    fieldName: string,
    maxCount: number = 10,
    multerConfig: MulterConfig = {},
    sharpConfig: SharpConfig = {}
  ) {
    const config = { ...this.defaultConfig, ...multerConfig };
    const storage = this.createStorage(config);

    const upload = multer({
      storage,
      limits: { fileSize: config.maxFileSize },
      fileFilter: this.createFileFilter(config.allowedMimeTypes),
    }).array(fieldName, maxCount);

    return async (req: Request, res: any, next: any) => {
      upload(req, res, async (err: any) => {
        if (err) {
          return next(err);
        }

        if (req.files && Array.isArray(req.files)) {
          const files = req.files as ProcessedFile[];

          // Optimize all images
          for (const file of files) {
            if (
              file.mimetype.startsWith("image/") &&
              (sharpConfig.enabled ?? this.defaultSharpConfig.enabled)
            ) {
              try {
                const { originalSize, optimizedSize } =
                  await this.optimizeImage(file.path, sharpConfig);

                file.optimized = true;
                file.originalSize = originalSize;
                file.optimizedSize = optimizedSize;

                // Update filename if format changed
                const newFormat = sharpConfig.format || "webp";
                const ext = path.extname(file.filename);
                const newExt = `.${newFormat}`;

                if (ext !== newExt) {
                  file.filename = file.filename.replace(ext, newExt);
                  file.path = file.path.replace(ext, newExt);
                }

                console.log(
                  `✓ Image optimized: ${file.originalname} (${Math.round(
                    (1 - optimizedSize / originalSize) * 100
                  )}% reduction)`
                );
              } catch (error) {
                console.error(
                  `✗ Image optimization failed for ${file.originalname}:`,
                  error
                );
              }
            }
          }
        }

        next();
      });
    };
  }

  fields(
    fields: { name: string; maxCount: number }[],
    multerConfig: MulterConfig = {},
    sharpConfig: SharpConfig = {}
  ) {
    const config = { ...this.defaultConfig, ...multerConfig };
    const storage = this.createStorage(config);

    const upload = multer({
      storage,
      limits: { fileSize: config.maxFileSize },
      fileFilter: this.createFileFilter(config.allowedMimeTypes),
    }).fields(fields);

    return async (req: Request, res: any, next: any) => {
      upload(req, res, async (err: any) => {
        if (err) {
          return next(err);
        }

        if (req.files && typeof req.files === "object") {
          const filesObj = req.files as {
            [fieldname: string]: ProcessedFile[];
          };

          // Optimize all images in all fields
          for (const fieldName in filesObj) {
            const files = filesObj[fieldName];

            for (const file of files) {
              if (
                file.mimetype.startsWith("image/") &&
                (sharpConfig.enabled ?? this.defaultSharpConfig.enabled)
              ) {
                try {
                  const { originalSize, optimizedSize } =
                    await this.optimizeImage(file.path, sharpConfig);

                  file.optimized = true;
                  file.originalSize = originalSize;
                  file.optimizedSize = optimizedSize;

                  // Update filename if format changed
                  const newFormat = sharpConfig.format || "webp";
                  const ext = path.extname(file.filename);
                  const newExt = `.${newFormat}`;

                  if (ext !== newExt) {
                    file.filename = file.filename.replace(ext, newExt);
                    file.path = file.path.replace(ext, newExt);
                  }

                  console.log(
                    `✓ Image optimized: ${file.originalname} (${Math.round(
                      (1 - optimizedSize / originalSize) * 100
                    )}% reduction)`
                  );
                } catch (error) {
                  console.error(
                    `✗ Image optimization failed for ${file.originalname}:`,
                    error
                  );
                }
              }
            }
          }
        }

        next();
      });
    };
  }

  deleteFile(filePath: string): void {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      console.log(`✓ File deleted: ${filePath}`);
    }
  }

  deleteFiles(filePaths: string[]): void {
    filePaths.forEach((filePath) => this.deleteFile(filePath));
  }
}

export default new MulterMiddleware();
