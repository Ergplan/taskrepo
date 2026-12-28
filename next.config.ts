import type { NextConfig } from 'next';

const config: NextConfig = {
  // The tutorial film is read from disk by its route, so it has to travel with that function when deployed.
  outputFileTracingIncludes: { '/api/help/clip/[id]': ['./media/tutorial/*.mp4'] },
};
export default config;
