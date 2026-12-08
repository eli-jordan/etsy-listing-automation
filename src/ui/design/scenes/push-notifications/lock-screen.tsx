import { Banner, StatusBar } from "./_parts";

export const meta = {
  title: "Lock screen at 10:00",
  viewport: "mobile",
  description:
    "Each kind of push: the morning roll-up, a summary of several at once, one order, and a shop alert. Tap one to see where it opens.",
};

export default function Frame() {
  return (
    <div className="ios ios--wallpaper">
      <StatusBar />
      <div className="ios-lock__date">Tuesday, December 8</div>
      <div className="ios-lock__clock">10:00</div>
      <div className="ios-lock__stack">
        <Banner
          title="4 orders need you"
          body="Oldest: Sarah's question, since yesterday. Also: Etsy sign-in ends in 11 days."
          when="now"
          goto="push-notifications/orders"
        />
        <Banner
          title="3 orders need you"
          body="Tom's shipped note, Priya's proof and Mei's photo"
          when="7:58"
          goto="push-notifications/orders"
        />
        <div className="ios-lock__group">Yesterday</div>
        <Banner
          title="Sarah has a question"
          body="About the Western Pet Portrait Tee"
          when="15:40"
          goto="push-notifications/order"
        />
        <Banner
          title="Etsy sign-in ends in 12 days"
          body="Sign in again before December 20, or orders stop syncing."
          when="09:00"
          goto="push-notifications/admin-alert"
        />
      </div>
      <span className="ios-lock__bar" />
    </div>
  );
}
