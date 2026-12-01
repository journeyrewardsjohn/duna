import "@/components/player/player.css";
import "@/components/checkout/checkout.css";

/** The shape of checkout: the steps on the left, the summary on the right. */
export default function CheckoutLoading() {
  return (
    <div aria-busy="true" className="pp">
      <h1 className="td-display pp-title">Join in a few clear steps.</h1>
      <p className="td-sr" role="status">
        Loading checkout
      </p>
      <div className="ck-layout">
        <div className="ck-main">
          <span className="td-skel ck-skel" style={{ blockSize: 160 }} />
          <span className="td-skel ck-skel" style={{ blockSize: 200 }} />
          <span className="td-skel ck-skel" style={{ blockSize: 140 }} />
        </div>
        <span className="td-skel ck-skel" style={{ blockSize: 320 }} />
      </div>
    </div>
  );
}
