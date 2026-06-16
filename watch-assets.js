const fs = require('fs');
const path = require('path');

const srcDir = path.join(__dirname, 'src');
const distDir = path.join(__dirname, 'dist');

console.log(`Watching for asset changes in: ${srcDir}...`);

function copyFile(filename) {
  const srcPath = path.join(srcDir, filename);
  const destPath = path.join(distDir, filename);
  
  if (fs.existsSync(srcPath)) {
    try {
      fs.copyFileSync(srcPath, destPath);
      console.log(`Updated: ${filename}`);
    } catch (err) {
      console.error(`Error copying ${filename}:`, err);
    }
  }
}

// Watch directory recursively (supported on Windows)
fs.watch(srcDir, { recursive: true }, (eventType, filename) => {
  if (!filename) return;
  
  // Skip css files as they are handled by tailwind CSS CLI watcher
  if (filename.endsWith('.css')) return;
  
  // Only copy files we care about (js, html, json, png, etc.)
  const ext = path.extname(filename);
  if (['.json', '.html', '.js', '.png', '.jpg', '.svg'].includes(ext)) {
    // Check if it's inside icons or at the root of src
    copyFile(filename);
  }
});
