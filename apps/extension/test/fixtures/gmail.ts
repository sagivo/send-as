/**
 * Hand-built approximations of Gmail's compose markup (semantic hooks only).
 * When Gmail changes, capture the real markup and update these + src/gmail/selectors.ts.
 */
export const newCompose = `
<div role="dialog" aria-label="New Message" id="c1">
  <form method="POST">
    <div name="to" aria-label="To">
      <span email="Client@Example.com" data-hovercard-id="Client@Example.com">Client</span>
      <span email="second@example.com">Second</span>
      <input type="text" value="" />
    </div>
    <div aria-label="Cc"><span email="cc@example.com">CC</span></div>
    <input name="subjectbox" value="Invoice 42" />
  </form>
  <div role="textbox" aria-label="Message Body" contenteditable="true" g_editable="true">
    <div>Hello <b>there</b>,</div><div><br></div><div>Pay <a href="https://pay.example.com/42">here</a></div>
    <div class="gmail_signature">-- Sam</div>
  </div>
  <div role="button" data-tooltip="Send (Ctrl-Enter)" aria-label="Send ‪(Ctrl-Enter)‬" id="send1"><span id="send-label">Send</span></div>
  <div role="button" aria-label="Discard draft ‪(Ctrl-Shift-D)‬" id="discard1"></div>
</div>`;

export const inlineReply = `
<div role="main">
  <h2 class="hP">Quarterly numbers</h2>
  <div class="message">
    <span email="client@example.com">Client</span> to
    <span data-hovercard-id="sam@biz.com">me</span>
  </div>
  <div id="reply" class="reply-compose">
    <form>
      <div name="to"><span email="client@example.com">Client</span></div>
    </form>
    <div role="textbox" aria-label="Message Body" contenteditable="true"><div>Thanks!</div></div>
    <div role="button" data-tooltip="Send" id="send2">Send</div>
    <div role="button" aria-label="Discard draft" id="discard2"></div>
  </div>
</div>`;

/** A Gmail where the Send button and recipient hooks all changed. */
export const brokenCompose = `
<div role="dialog">
  <div role="textbox" aria-label="Message Body" contenteditable="true"><div>Hi</div></div>
  <div class="zz9" id="oops">Go</div>
</div>`;

export const withAttachment = newCompose.replace("</form>", '</form><div aria-label="Attachment: report.pdf"></div>');
