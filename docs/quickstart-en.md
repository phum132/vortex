# Vortex for Windows

[คู่มือภาษาไทย](quickstart-th.md) · [Project overview](../README.md)

Vortex uses Thai labels. The names in bold below match the buttons in the app.

## Start with a folder

1. Extract the complete Windows x64 archive. Keep the executable and any bundled DLLs together. Vortex requires the Microsoft Edge WebView2 Runtime.
2. Open `vortex.exe` and select a trusted folder. You can also drag a folder onto the executable. To switch folders, click **เลือกโฟลเดอร์**.
3. Press **Ctrl K** and search for a name, extension or phrase. A folder scan includes up to 100,000 files and indexes supported UTF-8 text up to 512 KiB per file and 64 MiB total. It does not extract text from PDFs or images.
4. Open **ภาพรวม** (Overview) and click a colored area to explore a category. Click a file to inspect it. Click an image to zoom or drag the video timeline to seek. Use the left and right arrow keys for adjacent items on the current page. Press **Esc** to close.
5. If a codec is unavailable, use **เปิดตำแหน่งไฟล์** to locate the file in Explorer.

## Search all fixed drives

Close the folder picker and click **ทั้งเครื่อง**, or run `vortex.exe --all`. This mode stores the inventory in RAM and searches names and paths. Try `.mp4` or a drive prefix such as `D:\`. Under **รายละเอียดการสแกน** you can see how many entries were skipped on each drive. These include inaccessible paths, reparse points, offline files, the Recycle Bin and System Volume Information.

- **ไฟล์ซ้ำ → เริ่มตรวจไฟล์ซ้ำ** compares non-empty files of the same size using BLAKE3. Files with matching hashes and sizes appear together.
- **ภาพคล้ายกัน → เริ่มเปรียบเทียบภาพ** compares JPEG, PNG, WebP and BMP images up to 40 MiB each, subject to decoding limits. Exact copies can also appear in these groups during a whole-PC scan.
- Both checks can take time. Click **ยกเลิกการสแกน** to cancel. Run the checks again after a rescan or removal.

## Review and recycle

Click **ลบไฟล์** on a single file or tick up to 100 entries and click **ลบที่เลือก**. Selections can span pages of the same list. Review every path, especially if all copies in a group are selected. Leave Windows and application files in place.

Click **ย้ายไปถังรีไซเคิล** only after checking the list. Click **ยกเลิก** to cancel. Supported paths are on local fixed drives with a working Recycle Bin and fewer than 260 UTF-16 code units. Cancel if Windows warns that it will permanently delete anything. If the operation only partly succeeds, inspect both the original folder and the Recycle Bin. Use **Restore** in the Windows Recycle Bin to recover a recycled file, then rescan.

The browser preview labeled **ข้อมูลตัวอย่าง** runs on synthetic data. Its controls affect only the preview.
