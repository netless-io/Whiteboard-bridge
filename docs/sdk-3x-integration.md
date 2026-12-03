# White Web SDK 3.x in Native

Native room teardown calls `room.leaveRoom()` on White Web SDK 3.x. A disconnect error is still reported to the host. The SDK releases the local Room, Appliance, and WindowManager after a failed disconnect, so a host retry should start with a new Room.

Multi-window replay in `white-web-sdk@3.0.0-beta.0` initializes WindowManager from the first frame of the requested recording interval. The starting frame must already contain WindowManager attributes. Recordings that initialize WindowManager later can be played from an interval that starts after those attributes appear. This SDK version cannot play the earlier segment in multi-window mode.

`enableApplianceDiagrams` enables Mermaid and Markmap in Appliance rooms. It requires `enableAppliancePlugin`. A diagram insertion request with either capability unavailable returns `ApplianceDiagramsUnavailable`.

The Markmap layout bundle pins `mdast-util-gfm-autolink-literal` to 2.0.0. Its later 2.x versions use regular expression lookbehind, which iOS 12 WebKit rejects when loading the bundle. WebViews without `Intl.Segmenter` load its polyfill before the layout module.

The existing IFrame, cursor, and audio/video packages still declare White Web SDK 2.x or React 16 peer ranges. Their specialized interactions are outside the 3.0 beta test matrix.
