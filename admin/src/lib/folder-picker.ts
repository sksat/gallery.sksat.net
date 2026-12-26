/**
 * Inline <head> script: mark <html> with `data-no-folder-picker` where the
 * browser cannot pick a folder (webkitdirectory): iOS Safari has the
 * attribute but cannot, and an iPad may say it is a Mac. Known before the
 * first paint, the button (UploadFolderButton) is there or not from the
 * start: shown later, it moved the toolbar's other buttons, and a press on
 * one of them at that moment was lost.
 */
export const folderPickerInitScript = `(function(){var n=navigator;if(/iPad|iPhone|iPod/.test(n.userAgent)||n.platform==="MacIntel"&&n.maxTouchPoints>1||!("webkitdirectory"in document.createElement("input")))document.documentElement.setAttribute("data-no-folder-picker","")})()`;
