import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { Shell } from "./_Shell";
import { byReceipt } from "./_fixtures";
import { BuyerCard, StateTag, go } from "./_parts";
import "./_states.css";

export const meta = {
  title: "Order · approved, on hold in Printify · v1",
  viewport: "laptop",
  description:
    "After the buyer approved: upscale, cutout and print check done, the order waits on hold for the seller to approve it in Printify.",
};

const order = byReceipt("4269177730");
const design = order.candidates[0].image;

const STEPS: { name: string; detail: string; when: string; current?: boolean }[] = [
  { name: "Buyer approved", detail: "“Love it, go ahead!” on Etsy Messages", when: "Nov 30, 4:12 pm" },
  { name: "Upscaled 2048 → 4096 px", detail: "Kittl upscale", when: "4:13 pm" },
  { name: "Cutout", detail: "Key-colour background removed, transparent PNG", when: "4:14 pm" },
  { name: "Print area check passed", detail: "Fits 12 × 14.5 in front at 283 DPI, no edge clipping", when: "4:14 pm" },
  { name: "Uploaded to Printify", detail: "print-4269177730.png, 6.8 MB", when: "4:15 pm" },
  { name: "Order created, on hold", detail: "Printify order #6748F2C1 · waiting for your approval", when: "4:15 pm", current: true },
];

export default function OrderInPrintify() {
  return (
    <Shell>
      <div className="co-st">
        <div className="page-head">
          <button type="button" className="back-crumb" data-goto={go("orders")}>
            <ArrowLeftIcon aria-hidden="true" />
            Orders
          </button>
          <h1 className="page-head__title co-num">Order #{order.receipt}</h1>
          <StateTag state={order.state} />
          <span className="page-head__meta">
            {order.buyer} · {order.listing} · approved by the buyer Nov 30
          </span>
        </div>

        <div className="co-order">
          <aside>
            <BuyerCard order={order} />
          </aside>

          <div>
            <section className="co-panel">
              <div className="co-st-panel-head">
                <h2 className="co-panel__title">Waiting for you in Printify</h2>
                <span className="co-muted co-small co-num">Printify order #6748F2C1 · on hold</span>
              </div>
              <div className="co-st-fulfil">
                <figure className="co-st-printfile">
                  <div className="co-candidate__art">
                    <img src={design} alt="Final print file: black cat in a gothic arch with roses" />
                  </div>
                  <figcaption className="co-st-file-meta">
                    <span className="co-st-file-name">print-4269177730.png</span>
                    <span className="co-muted co-num">4096 × 4955 px · front, 12 × 14.5 in</span>
                  </figcaption>
                </figure>

                <div className="co-st-summary">
                  <dl className="co-st-facts2">
                    <div>
                      <dt>Garment</dt>
                      <dd>Comfort Colors 1717</dd>
                    </div>
                    <div>
                      <dt>Variant</dt>
                      <dd>{order.variant}</dd>
                    </div>
                    <div>
                      <dt>Print provider</dt>
                      <dd>
                        Monster Digital
                        <span className="co-st-facts2__sub">from the Metal Pet Tee garment profile</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Ships to</dt>
                      <dd>Jo W. · Portland, OR</dd>
                    </div>
                    <div>
                      <dt>Production</dt>
                      <dd className="co-num">$12.47</dd>
                    </div>
                    <div>
                      <dt>Shipping</dt>
                      <dd className="co-num">$4.75 · Standard</dd>
                    </div>
                  </dl>
                  <div className="co-st-total">
                    <span>
                      Printify charges
                      <small>Buyer paid $34.00 on Etsy</small>
                    </span>
                    <span>$17.22</span>
                  </div>
                  <button type="button" className="btn btn-primary">
                    Approve in Printify
                    <ArrowSquareOutIcon aria-hidden="true" />
                  </button>
                  <p className="co-st-hint">
                    <InfoIcon aria-hidden="true" />
                    <span>
                      Production starts only when you approve it in Printify. Tracking goes to Etsy automatically at Ready to
                      ship.
                    </span>
                  </p>
                </div>
              </div>
            </section>

            <section className="co-panel">
              <div className="co-st-panel-head">
                <h2 className="co-panel__title">After the buyer approved</h2>
                <span className="co-muted co-small">Ran automatically in 3 minutes</span>
              </div>
              <ol className="co-steps">
                {STEPS.map((s) => (
                  <li key={s.name} className={s.current ? "is-current" : undefined}>
                    {s.current ? (
                      <ClockIcon className="co-steps__icon--wait" weight="fill" aria-hidden="true" />
                    ) : (
                      <CheckCircleIcon className="co-steps__icon--done" weight="fill" aria-hidden="true" />
                    )}
                    <span>
                      <span className="co-st-step-name">{s.name}</span>
                      <span className="co-st-step-detail"> · {s.detail}</span>
                    </span>
                    <span className="co-st-step-when">{s.when}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="co-panel">
              <div className="co-st-panel-head">
                <h2 className="co-panel__title">What happens next</h2>
                <span className="co-muted co-small">Nothing more to do here</span>
              </div>
              <ol className="co-st-next">
                <li className="co-st-next__step">
                  <span className="co-st-next__icon">
                    <PackageIcon aria-hidden="true" />
                  </span>
                  <span>
                    <span className="co-st-next__name">Ready to ship</span>
                    <span className="co-st-next__who">Monster Digital prints and packs it, usually in 2-5 days</span>
                  </span>
                </li>
                <li className="co-st-next__arrow" aria-hidden="true"><ArrowRightIcon size={18} /></li>
                <li className="co-st-next__step">
                  <span className="co-st-next__icon">
                    <UploadSimpleIcon aria-hidden="true" />
                  </span>
                  <span>
                    <span className="co-st-next__name">Tracking pushed to Etsy</span>
                    <span className="co-st-next__who">The hourly check marks the order shipped; Etsy emails Jo</span>
                  </span>
                </li>
                <li className="co-st-next__arrow" aria-hidden="true"><ArrowRightIcon size={18} /></li>
                <li className="co-st-next__step">
                  <span className="co-st-next__icon">
                    <TruckIcon aria-hidden="true" />
                  </span>
                  <span>
                    <span className="co-st-next__name">Carrier updates</span>
                    <span className="co-st-next__who">Etsy shows pre-transit, in transit and delivered from the carrier</span>
                  </span>
                </li>
              </ol>
            </section>
          </div>
        </div>
      </div>
    </Shell>
  );
}
