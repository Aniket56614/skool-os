-- CreateTable
CREATE TABLE "_LibraryBookClasses" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_LibraryBookClasses_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_LibraryBookClasses_B_index" ON "_LibraryBookClasses"("B");

-- AddForeignKey
ALTER TABLE "_LibraryBookClasses" ADD CONSTRAINT "_LibraryBookClasses_A_fkey" FOREIGN KEY ("A") REFERENCES "LibraryBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_LibraryBookClasses" ADD CONSTRAINT "_LibraryBookClasses_B_fkey" FOREIGN KEY ("B") REFERENCES "SchoolClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

