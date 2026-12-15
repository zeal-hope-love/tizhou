import type { Bank, QOption, QType, Question } from '../types'
import { uid } from '../lib/utils'

function q(
  type: QType,
  stem: string,
  optionTexts: string[],
  answer: string,
  explanation: string,
): Question {
  const options: QOption[] = optionTexts.map((text, i) => ({
    key: String.fromCharCode(65 + i),
    text,
  }))
  return {
    id: uid(),
    type,
    stem,
    options,
    answer,
    explanation,
    tip: '',
    aiGenerated: false,
    seenCount: 0,
    correctCount: 0,
    wrong: false,
  }
}

export function createDemoBank(): Bank {
  const now = Date.now()
  const questions: Question[] = [
    q(
      'single',
      '计算机网络中，OSI 参考模型共分为几层？',
      ['4 层', '5 层', '6 层', '7 层'],
      'D',
      'OSI 参考模型自下而上分为物理层、数据链路层、网络层、传输层、会话层、表示层、应用层，共 7 层。',
    ),
    q(
      'single',
      '下列哪个协议工作在传输层？',
      ['HTTP', 'TCP', 'IP', 'ARP'],
      'B',
      'TCP 是传输层协议；HTTP 是应用层协议，IP 是网络层协议，ARP 用于地址解析。',
    ),
    q(
      'single',
      'IPv4 地址的长度是多少位？',
      ['32 位', '64 位', '128 位', '256 位'],
      'A',
      'IPv4 地址为 32 位，IPv6 地址为 128 位。',
    ),
    q(
      'single',
      '域名解析使用的协议是？',
      ['DHCP', 'DNS', 'FTP', 'SMTP'],
      'B',
      'DNS（域名系统）负责把域名解析为 IP 地址。',
    ),
    q(
      'single',
      '下列哪个是私有 IP 地址？',
      ['8.8.8.8', '192.168.1.10', '114.114.114.114', '1.1.1.1'],
      'B',
      '192.168.0.0/16 属于 RFC1918 规定的私有地址段，其余为公网地址。',
    ),
    q(
      'single',
      'TCP 建立连接需要几次握手？',
      ['1 次', '2 次', '3 次', '4 次'],
      'C',
      'TCP 通过三次握手建立连接：SYN、SYN+ACK、ACK。',
    ),
    q(
      'multiple',
      '下列属于应用层协议的有？',
      ['HTTP', 'FTP', 'TCP', 'DNS'],
      'ABD',
      'HTTP、FTP、DNS 均为应用层协议，TCP 属于传输层协议。',
    ),
    q(
      'multiple',
      '关于 UDP，下列说法正确的有？',
      ['无连接', '可靠传输', '开销小', '支持广播'],
      'ACD',
      'UDP 无连接、开销小、支持广播，但不保证可靠传输。',
    ),
    q(
      'judge',
      '交换机工作在数据链路层。',
      [],
      '对',
      '交换机依据 MAC 地址转发数据帧，工作在数据链路层。',
    ),
    q(
      'judge',
      'IP 协议提供可靠传输。',
      [],
      '错',
      'IP 协议提供尽力而为的不可靠传输，可靠性由上层（如 TCP）保证。',
    ),
    q(
      'fill',
      '一个 C 类 IPv4 地址的默认子网掩码是 ____。',
      [],
      '255.255.255.0',
      'C 类地址默认子网掩码为 255.255.255.0，对应 /24。',
    ),
    q(
      'short',
      '简述 TCP 三次握手的过程。',
      [],
      '客户端发送 SYN 报文请求建立连接；服务器回复 SYN+ACK 表示同意并同步序号；客户端再回复 ACK 确认，连接建立。',
      '三次握手用于同步双方初始序号并确认收发能力，防止历史失效连接请求造成资源浪费。',
    ),
  ]

  return {
    id: uid(),
    name: '示例题库 · 计算机网络基础',
    createdAt: now,
    updatedAt: now,
    questions,
  }
}
