'use strict';
const { randomBytes } = require('node:crypto');

// Only public image URLs go into the database. Credentials never reach the browser.
function cloudinaryStorage(env, hosted, request = fetch) {
  const cloud = env.CLOUDINARY_CLOUD_NAME?.trim();
  const key = env.CLOUDINARY_API_KEY?.trim();
  const secret = env.CLOUDINARY_API_SECRET?.trim();
  if (!hosted && !cloud && !key && !secret) return null;

  const configured = Boolean(cloud && /^[a-z0-9_-]+$/i.test(cloud) && key && secret);
  const base = 'https://res.cloudinary.com/' + cloud + '/image/upload/';
  const isImage = url => Boolean(cloud && typeof url === 'string' && url.startsWith(base) &&
    /^v[0-9]+\/dpcist\/[a-f0-9]{32}\.webp$/.test(url.slice(base.length)));

  async function upload(bytes) {
    if (!configured) {
      throw Object.assign(new Error('Photo uploads require the Cloudinary cloud name, API key and API secret in hosting settings.'), {status:503});
    }
    const publicId = 'dpcist/' + randomBytes(16).toString('hex');
    const body = new FormData();
    body.set('file', new Blob([bytes], {type:'image/webp'}), 'photo.webp');
    body.set('public_id', publicId);
    body.set('overwrite', 'false');
    try {
      const response = await request('https://api.cloudinary.com/v1_1/' + cloud + '/image/upload', {
        method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(45000),
        headers: {Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64')}
      });
      if (!response.ok) {
        console.error('Cloudinary upload HTTP status:', response.status);
        throw Error('Upload rejected');
      }
      const result = await response.json();
      if (result.existing || result.public_id !== publicId || !isImage(result.secure_url) ||
          !result.secure_url.endsWith('/' + publicId + '.webp')) throw Error('Unexpected upload result');
      return result.secure_url;
    } catch {
      // Never echo the provider response or request details to the caller.
      throw Object.assign(new Error('Cloudinary did not confirm the upload. Check the connection, API keys and usage limits before retrying.'), {status:502});
    }
  }
  return {configured, isImage, upload};
}
module.exports = {cloudinaryStorage};
