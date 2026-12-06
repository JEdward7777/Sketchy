/**
 * The room code in the room header, as a button (decision 0032 item 6):
 * a tap shows the code large and the join QR, so a late agent can scan in
 * mid-game. On every room screen, the lobby included.
 *
 * - Public information only (the code and `joinUrl`), the same markup for
 *   every player, faker included.
 * - A local dialog that sends nothing: no game state changes, no pause.
 *   The button and the dialog are `data-hold-exempt`, so even the host's
 *   tap is not a 0004 "hold" (like the rules sheet).
 * - The dialog lives in `<body>`: short landscape screens fold the header
 *   into the floating tools button (O-18, O-20), where this button is
 *   still one tap away. Close, Escape or a backdrop tap closes it.
 */

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { HOLD_EXEMPT_ATTR } from '../game/hold-throttle';
import { joinUrl } from '../lobby/join-url';
import { Button } from './ui';

const exempt = { [HOLD_EXEMPT_ATTR]: '' };

export function RoomCodeButton({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const url = joinUrl(location.origin, code);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="tag tag-code"
        aria-haspopup="dialog"
        aria-label={`Room ${code}: show the join code`}
        title="Show the join code"
        onClick={() => setOpen(true)}
        data-testid="header-code"
        {...exempt}
      >
        {/* Narrow phones drop the word "Room" so the controls stay on one row (polish.css). */}
        <span className="tag-room">Room </span>
        {code}
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          className="code-dialog"
          aria-labelledby={titleId}
          data-testid="code-dialog"
          {...exempt}
          onClose={close}
          onClick={(e) => {
            // A click on the dialog itself is its padding or the backdrop: close only when outside its box.
            const d = dialog.current;
            if (!d || e.target !== d) return;
            const r = d.getBoundingClientRect();
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
          }}
        >
          {open ? (
            <div className="stack code-dialog-body">
              <div className="row code-dialog-head">
                <h2 id={titleId} className="panel-title">
                  Recruit agents
                </h2>
                <Button variant="ghost" className="btn-small" onClick={close} data-testid="code-close" autoFocus>
                  Close
                </Button>
              </div>
              <div className="qr" data-testid="code-qr">
                <QRCodeSVG value={url} size={176} marginSize={0} title={`Join room ${code}`} />
              </div>
              <p className="room-code" data-testid="code-dialog-code">{code}</p>
              <p className="join-link" data-testid="code-dialog-link">{url}</p>
            </div>
          ) : null}
        </dialog>,
        document.body,
      )}
    </>
  );
}
