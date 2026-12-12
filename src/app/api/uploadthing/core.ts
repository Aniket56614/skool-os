import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError } from "uploadthing/server";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import { checkStorage } from "@/lib/school-limits";
import { roleCan } from "@/lib/rbac";

const f = createUploadthing();

/**
 * Explicit allowlists — no `blob`/catch-all and no SVG or HTML, which could
 * carry script. UploadThing checks the declared MIME type; the extension check
 * in each middleware stops a renamed file from slipping past on a spoofed type.
 */
const ATTACHMENT_EXTENSIONS = [
  "png", "jpg", "jpeg", "webp", "gif",
  "pdf", "txt", "csv",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx",
];
const PHOTO_EXTENSIONS = ["png", "jpg", "jpeg", "webp"];

function assertExtensions(files: readonly { name: string }[], allowed: string[]) {
  for (const file of files) {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!file.name.includes(".") || !allowed.includes(ext)) {
      throw new UploadThingError(`File type not allowed: ${file.name}`);
    }
  }
}

export const ourFileRouter = {
  attachmentUploader: f({
    "image/png": { maxFileSize: "8MB", maxFileCount: 5 },
    "image/jpeg": { maxFileSize: "8MB", maxFileCount: 5 },
    "image/webp": { maxFileSize: "8MB", maxFileCount: 5 },
    "image/gif": { maxFileSize: "8MB", maxFileCount: 5 },
    "application/pdf": { maxFileSize: "16MB", maxFileCount: 5 },
    "text/plain": { maxFileSize: "4MB", maxFileCount: 5 },
    "text/csv": { maxFileSize: "4MB", maxFileCount: 5 },
    "application/msword": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.ms-excel": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.ms-powerpoint": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": { maxFileSize: "16MB", maxFileCount: 5 },
  })
    .middleware(async ({ files }) => {
      const session = await assertAuthenticated();
      if (!session.schoolId) throw new UploadThingError("No school context.");
      assertExtensions(files, ATTACHMENT_EXTENSIONS);
      const overLimit = await checkStorage(session.schoolId, files.reduce((sum, f) => sum + f.size, 0));
      if (overLimit) throw new UploadThingError(overLimit);
      return { userId: session.userId, schoolId: session.schoolId };
    })
    .onUploadComplete(async ({ metadata, file }) => {
      return {
        uploadedById: metadata.userId,
        url: file.ufsUrl,
        key: file.key,
        name: file.name,
        size: file.size,
      };
    }),
  /** Files on support ticket messages, from a school (counts towards its storage) or from platform support. */
  ticketAttachmentUploader: f({
    "image/png": { maxFileSize: "8MB", maxFileCount: 5 },
    "image/jpeg": { maxFileSize: "8MB", maxFileCount: 5 },
    "image/webp": { maxFileSize: "8MB", maxFileCount: 5 },
    "image/gif": { maxFileSize: "8MB", maxFileCount: 5 },
    "application/pdf": { maxFileSize: "16MB", maxFileCount: 5 },
    "text/plain": { maxFileSize: "4MB", maxFileCount: 5 },
    "text/csv": { maxFileSize: "4MB", maxFileCount: 5 },
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { maxFileSize: "16MB", maxFileCount: 5 },
  })
    .middleware(async ({ files }) => {
      const session = await assertAuthenticated();
      const platform = roleCan(session, "platform.support");
      if (!platform && !(session.schoolId && roleCan(session, "support.tickets"))) throw new UploadThingError("You can't attach files to tickets.");
      assertExtensions(files, ATTACHMENT_EXTENSIONS);
      if (!platform && session.schoolId) {
        const overLimit = await checkStorage(session.schoolId, files.reduce((sum, f) => sum + f.size, 0));
        if (overLimit) throw new UploadThingError(overLimit);
      }
      return { userId: session.userId };
    })
    .onUploadComplete(async ({ file }) => {
      return { url: file.ufsUrl, key: file.key, name: file.name, size: file.size };
    }),
  /** Contracts, purchase orders and other files about a school, uploaded by Super Admins (not counted towards the school's storage). */
  platformDocumentUploader: f({
    "application/pdf": { maxFileSize: "16MB", maxFileCount: 1 },
    "image/png": { maxFileSize: "8MB", maxFileCount: 1 },
    "image/jpeg": { maxFileSize: "8MB", maxFileCount: 1 },
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { maxFileSize: "16MB", maxFileCount: 1 },
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { maxFileSize: "16MB", maxFileCount: 1 },
  })
    .middleware(async ({ files }) => {
      const session = await assertAuthenticated();
      if (!roleCan(session, "platform.editSchools") && !roleCan(session, "platform.billing")) throw new UploadThingError("You can't add school documents.");
      assertExtensions(files, ["pdf", "png", "jpg", "jpeg", "docx", "xlsx"]);
      return { userId: session.userId };
    })
    .onUploadComplete(async ({ file }) => {
      return { url: file.ufsUrl, key: file.key, name: file.name, size: file.size };
    }),
  profilePhotoUploader: f({
    "image/png": { maxFileSize: "4MB", maxFileCount: 1 },
    "image/jpeg": { maxFileSize: "4MB", maxFileCount: 1 },
    "image/webp": { maxFileSize: "4MB", maxFileCount: 1 },
  })
    .middleware(async ({ files }) => {
      const session = await assertAuthenticated();
      // Everyone except the platform-level Super Admin belongs to a school.
      if (!session.schoolId && session.role !== "SUPER_ADMIN") {
        throw new UploadThingError("No school context.");
      }
      assertExtensions(files, PHOTO_EXTENSIONS);
      return { userId: session.userId, schoolId: session.schoolId };
    })
    .onUploadComplete(async ({ file }) => {
      return { url: file.ufsUrl };
    }),
  schoolLogoUploader: f({
    "image/png": { maxFileSize: "2MB", maxFileCount: 1 },
    "image/jpeg": { maxFileSize: "2MB", maxFileCount: 1 },
    "image/webp": { maxFileSize: "2MB", maxFileCount: 1 },
  })
    .middleware(async ({ files }) => {
      const session = await assertPermission("school.manage");
      if (!session.schoolId) throw new UploadThingError("No school context.");
      assertExtensions(files, PHOTO_EXTENSIONS);
      return { userId: session.userId, schoolId: session.schoolId };
    })
    .onUploadComplete(async ({ file }) => {
      return { url: file.ufsUrl };
    }),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;
