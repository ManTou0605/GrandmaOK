import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('health check', () => {
    it('should return healthy API status', () => {
      const result = appController.getHello();

      expect(result).toMatchObject({
        success: true,
        message: 'Grandma OK API is running',
        version: '1.0.0',
        timestamp: expect.any(String),
      });
    });
  });
});
