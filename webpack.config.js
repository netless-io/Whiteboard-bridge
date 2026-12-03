/**
 * @type {import('webpack').Configuration}
 */

const path = require('path');
const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const {CleanWebpackPlugin} = require('clean-webpack-plugin');
const TerserJSPlugin = require('terser-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const CssMinimizerPlugin = require("css-minimizer-webpack-plugin");
const { DefinePlugin } = require('webpack');

function isApplianceWorkerSource(module) {
  return /[\\/]appliance-plugin[\\/]dist[\\/](?:fullWorker|subWorker)\.js\?raw$/.test(module.resource || "");
}

config = {
  entry: './src/index',
  output: {
    path: path.join(__dirname, '/build'),
    filename: `[name].[contenthash:8].js`,
    // Resolve lazy chunks beside index.html for file: and rawfile pages too.
    publicPath: "",
    // A failed optional preload must let the next import retry module execution.
    strictModuleExceptionHandling: true,
  },
  target: ["web", "es5"],
  resolve: {
    modules: [path.resolve(__dirname, 'node_modules'), 'node_modules'],
    alias: {
      // rbush v4 ships an ESM entry that the legacy Babel pipeline rewrites to
      // bare CommonJS globals. Use its official browser bundle in WebView builds.
      "rbush$": path.join(path.dirname(require.resolve("rbush")), "rbush.min.js"),
      // Keep white-web-sdk as one physical module. A local window-manager
      // file dependency otherwise causes webpack to bundle its pnpm copy too,
      // which initializes the global JavaScript loader a second time.
      "white-web-sdk$": require.resolve("white-web-sdk"),
      "@netless/window-manager/dist/style.css": require.resolve("@netless/window-manager").replace("index.js", "style.css"),
      // The CJS build turns built-in App imports into synchronous requires.
      "@netless/window-manager$": require.resolve("@netless/window-manager").replace(/index\.js$/, "index.mjs"),

      "@netless/appliance-plugin/dist/style.css": require.resolve("@netless/appliance-plugin").replace("appliance-plugin.js", "style.css"),
      "@netless/appliance-plugin/dist/subWorker.js": require.resolve("@netless/appliance-plugin").replace("appliance-plugin.js", "subWorker.js"),
      "@netless/appliance-plugin/dist/fullWorker.js": require.resolve("@netless/appliance-plugin").replace("appliance-plugin.js", "fullWorker.js"),
      "@netless/appliance-plugin$": require.resolve("@netless/appliance-plugin"),
      // white-web-sdk resolves these optional modules dynamically. The local
      // pnpm dependency tree used by window-manager does not expose the peer
      // package from the SDK's nested issuer, so resolve them from Bridge.
      "agora-foundation/lib/logger$": require.resolve("agora-foundation/lib/logger"),
      "agora-foundation/lib/logger/common$": require.resolve("agora-foundation/lib/logger/common"),
      "agora-foundation/package.json$": require.resolve("agora-foundation/package.json"),
    },
    extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs'],
    fallback: {
      buffer: require.resolve("buffer/"),
    }
  },
  optimization: {
    minimizer: [new TerserJSPlugin({extractComments: false, parallel: true}), new CssMinimizerPlugin({})],
    moduleIds: 'deterministic',
    runtimeChunk: 'single',
    splitChunks: {
      chunks: "all",
      cacheGroups: {
        applianceWorkerSources: {
          test: isApplianceWorkerSource,
          name(module) {
            return module.resource.includes("/fullWorker.js?") || module.resource.includes("\\fullWorker.js?")
              ? "appliance-worker-full-source" : "appliance-worker-sub-source";
          },
          chunks: "async",
          priority: 30,
          enforce: true,
        },
        white: {
          test: module => module.resource === require.resolve('white-web-sdk') || /[\\/]node_modules[\\/]white-web-sdk[\\/]/.test(module.resource || ''),
          name: 'web-sdk',
          chunks: 'initial',
          priority: 10,
          reuseExistingChunk: true
        },
        video: {
          test: /video/,
          name: 'video',
          chunks: 'initial',
          priority: 7,
          reuseExistingChunk: true
        },
        netless: {
          // Named async source chunks must never join this initial shared chunk.
          test: module => !isApplianceWorkerSource(module) && /@netless/.test(module.nameForCondition() || ""),
          name: 'netless',
          chunks: 'initial',
          priority: 7,
          reuseExistingChunk: true
        },
        vendors: {
          test: module => !isApplianceWorkerSource(module) && /[\\/]node_modules[\\/]/.test(module.nameForCondition() || ""),
          name: 'vendor',
          chunks: 'initial',
          priority: 1,
          reuseExistingChunk: true
        }
      }
    }
  },
  plugins: [
    new webpack.ProvidePlugin({
      Buffer: ['buffer', 'Buffer'],
    }),
    new webpack.NormalModuleReplacementPlugin(/^\.\/worker-factory(?:\.js)?$/, resource => {
      if (/[\\/]agora-foundation[\\/](?:lib|lib-es)[\\/]worker$/.test(resource.context)) {
        resource.request = path.resolve(__dirname, 'src/FoundationWorkerFactory.ts');
      }
    }),
    new webpack.NormalModuleReplacementPlugin(/^markmap-lib$/, resource => {
      if (/[\\/]appliance-plugin[\\/]dist$/.test(resource.context)) {
        resource.request = path.resolve(__dirname, 'src/bridge/NativeMarkmapTransformer.ts');
      }
    }),
    new CleanWebpackPlugin(),
    new HtmlWebpackPlugin({
      template: './src/index.html'
    }),
    new MiniCssExtractPlugin()
  ],
  module: {
    rules: [
      {
        test: /node_modules[\\/]rbush[\\/]rbush\.min\.js$/,
        type: "javascript/auto",
      },
      {
        test: /\.(ts|js|cjs|mjs)x?$/,
        type: "javascript/auto",
        resourceQuery: { not: [/raw/] },
        use: [
          "thread-loader",
          'babel-loader',
        ],
      },
      {
        test: /\.css$/,
        resourceQuery: { not: [/raw/] },
        use: [{loader: MiniCssExtractPlugin.loader}, 'css-loader']
      },
      {
        test: /\.(svg|png)/,
        use: ['file-loader']
      },
      {
        resourceQuery: /raw/,
        type: 'asset/source',
      }
    ],
    unknownContextCritical: false,
  },
  cache: {
    type: "filesystem",
    // 手动修改 node_modules 缓存不会失效。可以通过手动修改 config 或者删除 .cache 文件来触发，同时观察文件名是否有变化。
    buildDependencies: {
      config: [
        __filename,
        path.join(__dirname, 'babel.config.js'),
        path.join(__dirname, '.generated/foundation-worker.js'),
        path.join(__dirname, '.generated/foundation-worker.manifest.json'),
        require.resolve('white-web-sdk'),
        require.resolve('@netless/window-manager'),
        require.resolve('@netless/appliance-plugin'),
      ],
    },
  },
  devServer: {
    static: {
      directory: path.join(__dirname, 'build'),
    },
  }
};

module.exports = (env, argv) => {
  const sdkEntry = require('./scripts/check-model-preload-sdk').checkModelPreloadSdk();
  const pluginEntry = require('./scripts/check-model-preload-sdk').checkAppliancePreparation();
  config.resolve.alias['@netless/appliance-plugin$'] = pluginEntry;
  config.resolve.alias['white-web-sdk$'] = sdkEntry;
  config.cache.buildDependencies.config.push(sdkEntry);
  if (argv.mode === 'development') {
    config.output.filename = '[name].[hash].js';
  }
  config.plugins.push(new DefinePlugin({
    'process.env.NODE_ENV': JSON.stringify(argv.mode),
    'process.env.DEBUG': argv.mode === "development"
  }))
  return config;
}
