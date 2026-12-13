import { WhatsAppNotificationsService } from '../src/orders/whatsapp-notifications.service';

const config = {
  WHATSAPP_ACCESS_TOKEN: 'test-token',
  WHATSAPP_PHONE_NUMBER_ID: '123456',
  WHATSAPP_ORDER_TEMPLATE_NAME: 'order_update',
  WHATSAPP_ORDER_TEMPLATE_LANGUAGE: 'en',
  WHATSAPP_GRAPH_API_VERSION: 'v22.0',
};

describe('WhatsAppNotificationsService', () => {
  const keys = Object.keys(config) as (keyof typeof config)[];
  const originalEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    keys.forEach((key) => { process.env[key] = config[key]; });
    fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as typeof fetch;
  });

  afterEach(() => {
    keys.forEach((key) => {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key]!;
    });
    global.fetch = originalFetch;
  });

  it('does not send unless the customer opted in', async () => {
    await new WhatsAppNotificationsService().sendOrderUpdate(
      '+2348012345678', 'Ada', 'WH-ABCDE', 'AWAITING_VERIFICATION', false,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends an approved template with name, order code, and status parameters', async () => {
    await new WhatsAppNotificationsService().sendOrderUpdate(
      '+2348012345678', 'Ada', 'WH-ABCDE', 'CONFIRMED', true,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe('https://graph.facebook.com/v22.0/123456/messages');
    expect(JSON.parse(request.body)).toEqual({
      messaging_product: 'whatsapp',
      to: '2348012345678',
      type: 'template',
      template: {
        name: 'order_update',
        language: { code: 'en' },
        components: [{
          type: 'body',
          parameters: [
            { type: 'text', text: 'Ada' },
            { type: 'text', text: 'WH-ABCDE' },
            { type: 'text', text: 'Payment confirmed' },
          ],
        }],
      },
    });
  });

  it('stays disabled when any required configuration is missing', async () => {
    delete process.env.WHATSAPP_ORDER_TEMPLATE_NAME;
    await new WhatsAppNotificationsService().sendOrderUpdate(
      '+2348012345678', 'Ada', 'WH-ABCDE', 'CONFIRMED', true,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('logs provider failures without throwing into order processing', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network unavailable'));
    await expect(new WhatsAppNotificationsService().sendOrderUpdate(
      '+2348012345678', 'Ada', 'WH-ABCDE', 'CONFIRMED', true,
    )).resolves.toBeUndefined();
  });
});
