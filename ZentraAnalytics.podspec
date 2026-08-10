require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  # Was "Analytics" — far too generic for a global CocoaPods namespace, and a
  # collision with any other pod of that name would be a hard build failure in
  # the consuming app.
  s.name         = "ZentraAnalytics"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]

  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/zentra-sh/zentra-react-native.git", :tag => "v#{s.version}" }

  s.source_files = "ios/**/*.{h,m,mm,cpp}"
  s.private_header_files = "ios/**/*.h"

  # Apple requires third-party SDKs to ship a privacy manifest when they collect
  # data about the user or call a "required reason" API — this SDK does both, so
  # apps embedding it can be rejected at review without this bundle.
  s.resource_bundles = {
    "ZentraAnalytics" => ["ios/PrivacyInfo.xcprivacy"]
  }

  install_modules_dependencies(s)
end
