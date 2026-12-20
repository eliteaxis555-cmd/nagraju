// Host-neutral static export to out/.
// Deployed on any static host; Vercel Hobby licence risk accepted (AR-2 / OPS-06).
const nextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
