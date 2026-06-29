import { Controller, Post, Body, Get, Req, Res, UseGuards, HttpCode } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { AccessTokenGuard } from './guards/access-token.guard';
import { RefreshTokenGuard } from './guards/refresh-token.guard';
import { CurrentUser } from './decorators/current-user.decorator';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private setRefreshTokenCookie(res: Response, refreshToken: string) {
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  @Post('register')
  @HttpCode(201)
  async register(@Body() registerDto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const userAgent = req.headers['user-agent'] || 'unknown';
    const { accessToken, refreshToken } = await this.authService.register(registerDto, userAgent);
    this.setRefreshTokenCookie(res, refreshToken);
    return { accessToken };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() loginDto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const userAgent = req.headers['user-agent'] || 'unknown';
    const { accessToken, refreshToken } = await this.authService.login(loginDto, userAgent);
    this.setRefreshTokenCookie(res, refreshToken);
    return { accessToken };
  }

  @UseGuards(RefreshTokenGuard)
  @Post('refresh')
  @HttpCode(200)
  async refresh(@CurrentUser() user: any, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const oldRefreshToken = req.cookies['refreshToken'];
    const userAgent = req.headers['user-agent'] || 'unknown';
    const { accessToken, refreshToken } = await this.authService.refresh(oldRefreshToken, userAgent);
    this.setRefreshTokenCookie(res, refreshToken);
    return { accessToken };
  }

  @UseGuards(AccessTokenGuard)
  @Get('me')
  getMe(@CurrentUser() user: any) {
    return user;
  }

  @UseGuards(AccessTokenGuard)
  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentUser() user: any, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    // Intentar revocar por cookie (cliente web), si no hay cookie revocar todas las sesiones activas del usuario
    const refreshToken = req.cookies['refreshToken'];
    if (refreshToken) {
      await this.authService.logout(refreshToken);
    } else {
      // En Postman la cookie puede no enviarse: revocar todas las sesiones del usuario autenticado
      await this.authService.revokeAll(user.id);
    }
    res.clearCookie('refreshToken');
    return { message: 'Sesión cerrada exitosamente' };
  }

  @UseGuards(AccessTokenGuard)
  @Get('sessions')
  async getSessions(@CurrentUser() user: any) {
    return this.authService.getSessions(user.id);
  }
}
