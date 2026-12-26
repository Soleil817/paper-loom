/** @type {import('next').NextConfig} */
// 后端地址：开发/隧道默认本地；公网部署时设 BACKEND_URL 指向后端公网地址。
// 配合 NEXT_PUBLIC_API_BASE=""（浏览器走同源 /api），由 Next.js 服务端代理，避免 CORS 与隧道拦截。
const backendUrl = process.env.BACKEND_URL || "http://127.0.0.1:8000";
const nextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backendUrl}/api/:path*` }];
  },
};

export default nextConfig;
