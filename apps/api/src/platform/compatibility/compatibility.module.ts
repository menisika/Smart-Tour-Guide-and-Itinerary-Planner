import { Module } from '@nestjs/common';

import { CompatibilityController } from './compatibility.controller.ts';

@Module({ controllers: [CompatibilityController] })
export class CompatibilityModule {}
