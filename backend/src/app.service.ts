import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
   getHealth() {
    return {
      success: true,
      message: 'Grandma OK API is running',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
    };
  }
}
