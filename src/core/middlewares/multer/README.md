# Multer Service with Sharp Image Optimization

A powerful file upload middleware service with automatic image optimization using Sharp. Supports single, multiple, and multi-field file uploads with extensive configuration options.

## Features

- Single & multiple file uploads
- Multi-field file uploads
- Automatic image optimization with Sharp
- Configurable storage location
- File type validation
- File size limits
- Custom file naming
- Format conversion (JPEG, PNG, WebP, AVIF)
- Image resizing
- Automatic directory creation

## Installation

Multer and Sharp are already installed. The service is ready to use.

## Basic Usage

### 1. Single File Upload

```typescript
import type { Request, Response } from "express";
import multerService from "@/core/middlewares/multer/multer.service";

export class ProfileController {
  async uploadAvatar(req: Request, res: Response) {
    const file = req.file;

    if (!file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    res.json({
      message: "Avatar uploaded successfully",
      file: {
        filename: file.filename,
        path: file.path,
        size: file.size,
      },
    });
  }
}

// In routes
import { Router } from "express";
import multerService from "@/core/middlewares/multer/multer.service";

const router = Router();

router.post(
  "/avatar",
  multerService.single("avatar"), // fieldName
  (req, res) => controller.uploadAvatar(req, res)
);
```

### 2. Multiple Files Upload

```typescript
export class GalleryController {
  async uploadPhotos(req: Request, res: Response) {
    const files = req.files as Express.Multer.File[];

    if (!files || files.length === 0) {
      return res.status(400).json({ error: "No files uploaded" });
    }

    res.json({
      message: `${files.length} photos uploaded successfully`,
      files: files.map((f) => ({
        filename: f.filename,
        path: f.path,
        size: f.size,
      })),
    });
  }
}

// In routes
router.post(
  "/photos",
  multerService.multiple("photos", 5), // fieldName, maxCount
  (req, res) => controller.uploadPhotos(req, res)
);
```

### 3. Multi-Field Upload

```typescript
export class PostController {
  async createPost(req: Request, res: Response) {
    const files = req.files as {
      thumbnail?: Express.Multer.File[];
      gallery?: Express.Multer.File[];
    };

    res.json({
      message: "Post created successfully",
      thumbnail: files.thumbnail?.[0],
      gallery: files.gallery,
    });
  }
}

// In routes
router.post(
  "/posts",
  multerService.fields([
    { name: "thumbnail", maxCount: 1 },
    { name: "gallery", maxCount: 10 },
  ]),
  (req, res) => controller.createPost(req, res)
);
```

## Configuration

### Multer Configuration

```typescript
interface MulterConfig {
  destination?: string; // Default: "./storage"
  maxFileSize?: number; // Default: 10MB (in bytes)
  allowedMimeTypes?: string[]; // Default: image types
  fileNamePrefix?: string; // Default: ""
  preserveOriginalName?: boolean; // Default: false
}
```

### Sharp Configuration

```typescript
interface SharpConfig {
  enabled?: boolean; // Default: true
  resize?: {
    width?: number;
    height?: number;
    fit?: "cover" | "contain" | "fill" | "inside" | "outside";
  };
  format?: "jpeg" | "png" | "webp" | "avif"; // Default: "webp"
  quality?: number; // Default: 80
  withoutEnlargement?: boolean; // Default: true
}
```

## Advanced Usage

### Custom Storage Location

```typescript
router.post(
  "/documents",
  multerService.single("document", {
    destination: "./storage/documents",
    maxFileSize: 50 * 1024 * 1024, // 50MB
  }),
  handler
);
```

### Custom File Types

```typescript
router.post(
  "/videos",
  multerService.single(
    "video",
    {
      destination: "./storage/videos",
      allowedMimeTypes: ["video/mp4", "video/mpeg", "video/quicktime"],
      maxFileSize: 100 * 1024 * 1024, // 100MB
    },
    { enabled: false } // Disable Sharp for videos
  ),
  handler
);
```

### Image Optimization with Resize

```typescript
router.post(
  "/thumbnail",
  multerService.single(
    "image",
    {
      destination: "./storage/thumbnails",
      fileNamePrefix: "thumb-",
    },
    {
      enabled: true,
      resize: {
        width: 300,
        height: 300,
        fit: "cover",
      },
      format: "webp",
      quality: 85,
    }
  ),
  handler
);
```

### High-Quality Images

```typescript
router.post(
  "/portfolio",
  multerService.multiple(
    "images",
    20,
    {
      destination: "./storage/portfolio",
    },
    {
      enabled: true,
      resize: {
        width: 1920,
        height: 1080,
        fit: "inside",
      },
      format: "jpeg",
      quality: 95,
      withoutEnlargement: true,
    }
  ),
  handler
);
```

### Preserve Original Filename

```typescript
router.post(
  "/upload",
  multerService.single("file", {
    preserveOriginalName: true,
    fileNamePrefix: "user123-",
  }),
  handler
);
```

### Disable Image Optimization

```typescript
router.post(
  "/raw-image",
  multerService.single(
    "image",
    {},
    { enabled: false } // Keep original image
  ),
  handler
);
```

## File Deletion

### Delete Single File

```typescript
import multerService from "@/core/middlewares/multer/multer.service";

export class FileController {
  async deleteFile(req: Request, res: Response) {
    const { filePath } = req.body;

    multerService.deleteFile(filePath);

    res.json({ message: "File deleted successfully" });
  }
}
```

### Delete Multiple Files

```typescript
async deleteFiles(req: Request, res: Response) {
  const { filePaths } = req.body; // Array of file paths

  multerService.deleteFiles(filePaths);

  res.json({ message: "Files deleted successfully" });
}
```

## Accessing File Information

### Single File

```typescript
async uploadFile(req: Request, res: Response) {
  const file = req.file;

  console.log({
    fieldname: file.fieldname,
    originalname: file.originalname,
    encoding: file.encoding,
    mimetype: file.mimetype,
    destination: file.destination,
    filename: file.filename,
    path: file.path,
    size: file.size,
  });

  // If image was optimized
  if (file.optimized) {
    console.log({
      originalSize: file.originalSize,
      optimizedSize: file.optimizedSize,
      reduction: `${Math.round((1 - file.optimizedSize / file.originalSize) * 100)}%`,
    });
  }
}
```

### Multiple Files

```typescript
async uploadFiles(req: Request, res: Response) {
  const files = req.files as Express.Multer.File[];

  files.forEach((file) => {
    console.log(file.filename, file.size);
  });
}
```

### Multi-Field Files

```typescript
async uploadMultiField(req: Request, res: Response) {
  const files = req.files as {
    [fieldname: string]: Express.Multer.File[];
  };

  console.log("Avatar:", files.avatar?.[0]);
  console.log("Gallery:", files.gallery);
}
```

## Complete Example

```typescript
// product.controller.ts
import type { Request, Response } from "express";
import multerService from "@/core/middlewares/multer/multer.service";

export class ProductController {
  async createProduct(req: Request, res: Response) {
    const { name, description, price } = req.body;
    const files = req.files as {
      thumbnail?: Express.Multer.File[];
      images?: Express.Multer.File[];
    };

    // Save product to database
    const product = {
      name,
      description,
      price,
      thumbnail: files.thumbnail?.[0]?.filename,
      images: files.images?.map((f) => f.filename),
    };

    res.json({
      message: "Product created successfully",
      product,
    });
  }

  async deleteProduct(req: Request, res: Response) {
    const { id } = req.params;

    // Get product from database
    const product = {
      thumbnail: "thumb.jpg",
      images: ["img1.jpg", "img2.jpg"],
    };

    // Delete files
    if (product.thumbnail) {
      multerService.deleteFile(`./storage/${product.thumbnail}`);
    }

    if (product.images) {
      multerService.deleteFiles(
        product.images.map((img) => `./storage/${img}`)
      );
    }

    res.json({ message: "Product deleted successfully" });
  }
}

// product.routes.ts
import { Router } from "express";
import { ProductController } from "./product.controller";
import multerService from "@/core/middlewares/multer/multer.service";

const router = Router();
const controller = new ProductController();

router.post(
  "/products",
  multerService.fields(
    [
      { name: "thumbnail", maxCount: 1 },
      { name: "images", maxCount: 5 },
    ],
    {
      destination: "./storage/products",
      maxFileSize: 5 * 1024 * 1024, // 5MB
    },
    {
      resize: {
        width: 800,
        height: 800,
        fit: "inside",
      },
      format: "webp",
      quality: 85,
    }
  ),
  (req, res) => controller.createProduct(req, res)
);

router.delete("/products/:id", (req, res) =>
  controller.deleteProduct(req, res)
);

export default router;
```

## Image Format Comparison

| Format | Quality   | File Size | Browser Support | Use Case                   |
| ------ | --------- | --------- | --------------- | -------------------------- |
| JPEG   | Good      | Medium    | All browsers    | Photos, complex images     |
| PNG    | Excellent | Large     | All browsers    | Logos, transparency needed |
| WebP   | Excellent | Small     | Modern browsers | Best for web (recommended) |
| AVIF   | Excellent | Smallest  | Latest browsers | Cutting-edge optimization  |

## Error Handling

```typescript
import { Request, Response, NextFunction } from "express";

router.post(
  "/upload",
  multerService.single("file"),
  (req: Request, res: Response, next: NextFunction) => {
    // Your handler
  },
  (err: any, req: Request, res: Response, next: NextFunction) => {
    if (err) {
      return res.status(400).json({
        error: err.message,
      });
    }
    next();
  }
);
```

## Storage Structure

```
project/
├── src/
└── storage/              # Default storage location
    ├── products/
    ├── avatars/
    ├── documents/
    └── ...
```

## Tips & Best Practices

1. **Use WebP format** for best compression and quality balance
2. **Set appropriate file size limits** based on your use case
3. **Always validate file types** to prevent security issues
4. **Use resize** to limit image dimensions and save storage
5. **Enable withoutEnlargement** to prevent upscaling small images
6. **Delete old files** when updating or removing records
7. **Use different folders** for different file types
8. **Add file name prefixes** to organize files by user/category

## Troubleshooting

### Files not uploading

- Check `maxFileSize` limit
- Verify `allowedMimeTypes` includes your file type
- Ensure storage directory has write permissions

### Images not optimizing

- Verify Sharp is installed: `bun install sharp`
- Check `enabled: true` in SharpConfig
- Ensure file is an image type

### Storage directory not found

- The service creates directories automatically
- Check file system permissions
- Verify path is correct (relative to project root)
