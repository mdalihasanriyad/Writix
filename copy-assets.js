const fs = require('fs');
const path = require('path');

const srcDir = path.join(__dirname, 'src');
const distDir = path.join(__dirname, 'dist');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function copyFile(src, dest) {
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
    console.log(`Copied: ${path.relative(__dirname, src)} -> ${path.relative(__dirname, dest)}`);
  } else {
    console.warn(`Warning: Source file not found: ${src}`);
  }
}

function copyDirRecursive(src, dest) {
  ensureDir(dest);
  if (!fs.existsSync(src)) return;
  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (let entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
      console.log(`Copied: ${path.relative(__dirname, srcPath)} -> ${path.relative(__dirname, destPath)}`);
    }
  }
}

console.log('Copying assets...');
ensureDir(distDir);

// List of standard assets to copy
const filesToCopy = [
  'manifest.json',
  'popup.html',
  'popup.js',
  'background.js',
  'content.js'
];

filesToCopy.forEach(file => {
  copyFile(path.join(srcDir, file), path.join(distDir, file));
});

// Copy icons folder
const srcIcons = path.join(srcDir, 'icons');
const distIcons = path.join(distDir, 'icons');
copyDirRecursive(srcIcons, distIcons);

console.log('Asset copying complete.');
