# SPDX-License-Identifier: Apache-2.0
#
# NuCI app: OpenVPN (apps/nuci-app-openvpn).

include $(TOPDIR)/rules.mk

NUCI_APP_ID:=openvpn
NUCI_APP_TITLE:=NuCI app: OpenVPN
NUCI_APP_DEPENDS:=+openvpn-openssl
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
