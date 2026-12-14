import { Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../platform/config/app-config.ts';
import { FetchTransport } from './fetch-transport.ts';
import { PoliteReader } from './polite-reader.ts';
import { RecordedTransport } from './recorded-transport.ts';
import { WEB_PAGES } from './web-pages.port.ts';

/**
 * Binds the `WebPages` port: the websites themselves under the client's
 * configured name, or the pages recorded in the file `WEBSITE_RECORDINGS`
 * names. Building it opens nothing; the recordings are read when it is built.
 */
@Module({
  providers: [
    {
      provide: WEB_PAGES,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new PoliteReader(
          config.websites.recordings === null
            ? new FetchTransport()
            : new RecordedTransport(config.websites.recordings),
          config.cityData.sourcesUserAgent,
        ),
    },
  ],
  exports: [WEB_PAGES],
})
export class WebPagesModule {}
