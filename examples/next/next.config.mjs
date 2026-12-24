export default {
  async rewrites() {
    return [{ source: "/welcome", destination: "/" }];
  },
  transpilePackages: ["@tonkago/headless", "@tonkago/react", "@tonkago/next"],
  experimental: { cpus: 2 },
};
