const updateReplayEngineManifest = require('./scripts/replay-engine-manifest.cjs');
updateReplayEngineManifest();
const path = require('path');
const { CleanWebpackPlugin } = require('clean-webpack-plugin');
const CopyPlugin = require('copy-webpack-plugin');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const WorkboxPlugin = require('workbox-webpack-plugin');

module.exports = {
  entry: {
    main: './src/resources/js/main.js',
    offline_replay:
      './src/resources/js/replay/shared/src/resources/js/replay/main_replay.js',
    replay_ko: './src/resources/js/replay/shared/src/ko/ko.js',
    ko: './src/ko/ko.js',
    dark_color_scheme: './src/resources/js/utils/dark_color_scheme.js',
    is_embedded_in_other_website:
      './src/resources/js/utils/is_embedded_in_other_website.js',
  },
  output: {
    filename: '[name].bundle.js',
    path: path.resolve(__dirname, 'dist'),
  },
  optimization: {
    runtimeChunk: { name: 'runtime' }, // this is for code-sharing between "main.js" and "ko.js"
    splitChunks: {
      chunks: 'all',
    },
  },
  module: {
    rules: [
      {
        test: /\.png$/i,
        type: 'asset/resource',
        generator: {
          filename: 'resources/assets/costumes/[name].[contenthash][ext]',
        },
      },
    ],
  },
  plugins: [
    {
      apply(compiler) {
        compiler.hooks.beforeCompile.tap(
          'ReplayEngineManifest',
          updateReplayEngineManifest
        );
      },
    },
    new CleanWebpackPlugin(),
    new CopyPlugin({
      patterns: [
        {
          context: 'src/',
          from: 'resources/assets/**/*.+(json|png|mp3|wav)',
        },
        { from: 'src/en/manifest.json', to: 'en/manifest.json' },
        { from: 'src/ko/manifest.json', to: 'ko/manifest.json' },
        { from: 'src/zh/manifest.json', to: 'zh/manifest.json' },
        { from: 'src/resources/style.css', to: 'resources/style.css' },
        { from: 'src/index.html', to: 'index.html' },
        { from: 'src/replay/index.html', to: 'replay/index.html' },
        { from: 'src/resources/replay.css', to: 'resources/replay.css' },
        { from: 'src/sitemap.xml', to: 'sitemap.xml' },
        {
          from: 'src/google17755a85b1270793.html',
          to: 'google17755a85b1270793.html',
        },
      ],
    }),
    new HtmlWebpackPlugin({
      template: 'src/en/index.html',
      filename: 'en/index.html',
      chunks: [
        'runtime',
        'main',
        'dark_color_scheme',
        'is_embedded_in_other_website',
      ],
      chunksSortMode: 'manual',
      minify: {
        collapseWhitespace: true,
        removeComments: true,
      },
    }),
    new HtmlWebpackPlugin({
      template: 'src/ko/index.html',
      filename: 'ko/index.html',
      chunks: [
        'runtime',
        'ko',
        'main',
        'dark_color_scheme',
        'is_embedded_in_other_website',
      ],
      chunksSortMode: 'manual',
      minify: {
        collapseWhitespace: true,
        removeComments: true,
      },
    }),
    new HtmlWebpackPlugin({
      template: 'src/zh/index.html',
      filename: 'zh/index.html',
      chunks: [
        'runtime',
        'main',
        'dark_color_scheme',
        'is_embedded_in_other_website',
      ],
      chunksSortMode: 'manual',
      minify: {
        collapseWhitespace: true,
        removeComments: true,
      },
    }),
    new HtmlWebpackPlugin({
      template: 'src/en/update-history/index.html',
      filename: 'en/update-history/index.html',
      chunks: ['dark_color_scheme'],
      chunksSortMode: 'manual',
      minify: {
        collapseWhitespace: true,
        removeComments: true,
      },
    }),
    new HtmlWebpackPlugin({
      template: 'src/ko/update-history/index.html',
      filename: 'ko/update-history/index.html',
      chunks: ['dark_color_scheme'],
      chunksSortMode: 'manual',
      minify: {
        collapseWhitespace: true,
        removeComments: true,
      },
    }),
    new HtmlWebpackPlugin({
      template: 'src/zh/update-history/index.html',
      filename: 'zh/update-history/index.html',
      chunks: ['dark_color_scheme'],
      chunksSortMode: 'manual',
      minify: {
        collapseWhitespace: true,
        removeComments: true,
      },
    }),
    new HtmlWebpackPlugin({
      template: 'src/en/replay/index.html',
      filename: 'en/replay/index.html',
      chunks: ['runtime', 'offline_replay', 'dark_color_scheme'],
      chunksSortMode: 'manual',
      minify: { collapseWhitespace: true, removeComments: true },
    }),
    new HtmlWebpackPlugin({
      template: 'src/ko/replay/index.html',
      filename: 'ko/replay/index.html',
      chunks: ['runtime', 'replay_ko', 'offline_replay', 'dark_color_scheme'],
      chunksSortMode: 'manual',
      minify: { collapseWhitespace: true, removeComments: true },
    }),
    new HtmlWebpackPlugin({
      template: 'src/zh/replay/index.html',
      filename: 'zh/replay/index.html',
      chunks: ['runtime', 'offline_replay', 'dark_color_scheme'],
      chunksSortMode: 'manual',
      minify: { collapseWhitespace: true, removeComments: true },
    }),
    new WorkboxPlugin.GenerateSW({
      swDest: 'sw.js',
      // Development bundles contain inline source maps and exceed Workbox's 2 MiB default.
      maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      cleanupOutdatedCaches: true,
      skipWaiting: false,
    }),
  ],
};
