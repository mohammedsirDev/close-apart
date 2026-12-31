# Cloudflare R2 Setup & Auto-Delete Guide

**close apart** runs out of the box locally using `.tmp-booths/` when `R2_ENDPOINT` is unset. When deploying to production, set these environment variables to store booths inside Cloudflare R2 with zero database:

```env
R2_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
R2_ACCESS_KEY_ID=<YOUR_R2_ACCESS_KEY_ID>
R2_SECRET_ACCESS_KEY=<YOUR_R2_SECRET_ACCESS_KEY>
R2_BUCKET=<YOUR_BUCKET_NAME>
# Optional: custom public bucket domain or r2.dev URL (must use https://)
R2_PUBLIC_URL=https://media.yourdomain.com
```

Each booth session is stored strictly as plain objects inside an unguessable 11-character folder:

- `booths/{id}/data.json`
- `booths/{id}/a1.webp` .. `booths/{id}/a4.webp`
- `booths/{id}/sound.wav` (only when a custom audio/video clip is uploaded)

---

## 1. Bucket CORS Policy (Required for Canvas Strip Stitching)

In **Cloudflare Dashboard → R2 → Your Bucket → Settings → CORS Policy**, paste:

```json
[
  {
    "AllowedOrigins": ["*"],
    "AllowedMethods": ["GET"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["Content-Length", "Content-Range", "Accept-Ranges"],
    "MaxAgeSeconds": 86400
  }
]
```

> `crossOrigin="anonymous"` is set on every canvas image load so the high-resolution `1080px` PNG export works cleanly without tainting the canvas.

---

## 2. 7-Day Auto-Delete Lifecycle Rule

In **Cloudflare Dashboard → R2 → Your Bucket → Settings → Object Lifecycle Rules**:

1. Click **Add rule**.
2. Name: `expire-booths-7d`.
3. Prefix: `booths/`.
4. Action: **Delete uploaded objects** → **7 days** after upload.
5. Save the rule.

Users can also wipe any session instantly before 7 days via the **Delete immediately** button (`DELETE /api/booth/:id`).
