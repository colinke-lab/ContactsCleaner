'use strict';

const fs = require('fs');
const fsp = require('fs').promises;
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');

if (!ffmpegPath) {
  throw new Error('ffmpeg-static: no binary for this platform');
}
ffmpeg.setFfmpegPath(ffmpegPath);

/**
 * 从视频中均匀截取若干帧到 framesDir（JPEG）。
 * @param {string} videoPath
 * @param {string} framesDir
 * @param {number} [count=16]
 */
function extractFrames(videoPath, framesDir, count = 16) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(framesDir, { recursive: true });
    ffmpeg(videoPath)
      .on('end', () => resolve())
      .on('error', (err, _stdout, stderr) => {
        if (stderr) console.error('ffmpeg stderr:', stderr);
        reject(err);
      })
      .screenshots({
        count,
        folder: framesDir,
        filename: 'frame-%i.jpg',
        size: '640x360',
      });
  });
}

/**
 * 读取视频时长（秒）
 * @param {string} videoPath
 * @returns {Promise<number>}
 */
function getVideoDurationSeconds(videoPath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, (err, metadata) => {
      if (err) return reject(err);
      const d = metadata?.format?.duration;
      if (typeof d !== 'number' || Number.isNaN(d) || d <= 0) {
        return reject(new Error('ffprobe duration unavailable'));
      }
      resolve(d);
    });
  });
}

/**
 * @param {string} framesDir
 * @param {number} [max=8]
 * @returns {Promise<string[]>} data:image/jpeg;base64,... 列表
 */
async function readFrameDataUrls(framesDir, max = 16) {
  let names;
  try {
    names = await fsp.readdir(framesDir);
  } catch {
    return [];
  }
  const jpegs = names
    .filter((n) => /\.jpe?g$/i.test(n))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const urls = [];
  for (const n of jpegs.slice(0, max)) {
    const buf = await fsp.readFile(path.join(framesDir, n));
    urls.push(`data:image/jpeg;base64,${buf.toString('base64')}`);
  }
  return urls;
}

module.exports = { extractFrames, readFrameDataUrls, getVideoDurationSeconds };
