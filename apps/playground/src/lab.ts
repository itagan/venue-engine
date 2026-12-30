const demo = new URLSearchParams(location.search).get("demo");
if (demo === "feed") {
  void import("./labs/feed").then(({ mountFeedLab }) => mountFeedLab());
} else {
  void import("./labs/commands").then(({ mountCommandLab }) =>
    mountCommandLab(),
  );
}
